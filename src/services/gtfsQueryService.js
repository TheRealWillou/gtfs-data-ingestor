const Database = require('better-sqlite3');
const path = require('path');

class GTFSQueryService {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = null;
  }

  openConnection() {
    if (!this.db) {
      this.db = new Database(this.dbPath, { readonly: true });
    }
    return this.db;
  }

  closeConnection() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  // ===============================
  // QUERIES POUR LES STOPS (GARES)
  // ===============================

  searchStops(query, limit = 50) {
    const db = this.openConnection();
    
    const sql = `
      SELECT 
        stop_id,
        stop_name,
        stop_code,
        stop_lat,
        stop_lon,
        location_type
      FROM stops 
      WHERE stop_name LIKE ? 
      ORDER BY 
        CASE 
          WHEN stop_name LIKE ? THEN 1  -- Commence par
          WHEN stop_name LIKE ? THEN 2  -- Contient
          ELSE 3
        END,
        stop_name
      LIMIT ?
    `;
    
    const searchTerm = `%${query}%`;
    const startsWith = `${query}%`;
    
    return db.prepare(sql).all(searchTerm, startsWith, searchTerm, limit);
  }

  getStopById(stopId) {
    const db = this.openConnection();
    
    const sql = `
      SELECT * FROM stops 
      WHERE stop_id = ?
    `;
    
    return db.prepare(sql).get(stopId);
  }

  getStopsNearby(lat, lon, radiusKm = 5, limit = 20) {
    const db = this.openConnection();
    
    // Calcul approximatif de distance avec Haversine
    const sql = `
      SELECT 
        stop_id,
        stop_name,
        stop_code,
        stop_lat,
        stop_lon,
        location_type,
        (
          6371 * acos(
            cos(radians(?)) * cos(radians(stop_lat)) *
            cos(radians(stop_lon) - radians(?)) +
            sin(radians(?)) * sin(radians(stop_lat))
          )
        ) AS distance_km
      FROM stops 
      WHERE stop_lat IS NOT NULL 
        AND stop_lon IS NOT NULL
        AND (
          6371 * acos(
            cos(radians(?)) * cos(radians(stop_lat)) *
            cos(radians(stop_lon) - radians(?)) +
            sin(radians(?)) * sin(radians(stop_lat))
          )
        ) <= ?
      ORDER BY distance_km
      LIMIT ?
    `;
    
    return db.prepare(sql).all(lat, lon, lat, lat, lon, lat, radiusKm, limit);
  }

  // ===============================
  // QUERIES POUR LES ROUTES (LIGNES)
  // ===============================

  searchRoutes(query, limit = 50) {
    const db = this.openConnection();
    
    const sql = `
      SELECT 
        r.route_id,
        r.route_short_name,
        r.route_long_name,
        r.route_type,
        r.route_color,
        r.route_text_color,
        a.agency_name
      FROM routes r
      LEFT JOIN agency a ON r.agency_id = a.agency_id
      WHERE 
        r.route_short_name LIKE ? 
        OR r.route_long_name LIKE ?
      ORDER BY 
        r.route_short_name,
        r.route_long_name
      LIMIT ?
    `;
    
    const searchTerm = `%${query}%`;
    return db.prepare(sql).all(searchTerm, searchTerm, limit);
  }

  getRouteById(routeId) {
    const db = this.openConnection();
    
    const sql = `
      SELECT 
        r.*,
        a.agency_name,
        a.agency_url
      FROM routes r
      LEFT JOIN agency a ON r.agency_id = a.agency_id
      WHERE r.route_id = ?
    `;
    
    return db.prepare(sql).get(routeId);
  }

  getRoutesByType(routeType, limit = 100) {
    const db = this.openConnection();
    
    const sql = `
      SELECT 
        r.route_id,
        r.route_short_name,
        r.route_long_name,
        r.route_type,
        a.agency_name
      FROM routes r
      LEFT JOIN agency a ON r.agency_id = a.agency_id
      WHERE r.route_type = ?
      ORDER BY r.route_short_name, r.route_long_name
      LIMIT ?
    `;
    
    return db.prepare(sql).all(routeType, limit);
  }

  // ===============================
  // QUERIES CROISÉES
  // ===============================

  getRoutesByStop(stopId, limit = 50) {
    const db = this.openConnection();
    
    const sql = `
      SELECT DISTINCT
        r.route_id,
        r.route_short_name,
        r.route_long_name,
        r.route_type,
        r.route_color,
        a.agency_name
      FROM routes r
      INNER JOIN trips t ON r.route_id = t.route_id
      INNER JOIN stop_times st ON t.trip_id = st.trip_id
      LEFT JOIN agency a ON r.agency_id = a.agency_id
      WHERE st.stop_id = ?
      ORDER BY r.route_short_name
      LIMIT ?
    `;
    
    return db.prepare(sql).all(stopId, limit);
  }

  getStopsByRoute(routeId, limit = 100) {
    const db = this.openConnection();
    
    const sql = `
      SELECT DISTINCT
        s.stop_id,
        s.stop_name,
        s.stop_code,
        s.stop_lat,
        s.stop_lon,
        MIN(st.stop_sequence) as first_sequence
      FROM stops s
      INNER JOIN stop_times st ON s.stop_id = st.stop_id
      INNER JOIN trips t ON st.trip_id = t.trip_id
      WHERE t.route_id = ?
      GROUP BY s.stop_id, s.stop_name, s.stop_code, s.stop_lat, s.stop_lon
      ORDER BY first_sequence
      LIMIT ?
    `;
    
    return db.prepare(sql).all(routeId, limit);
  }

  // ===============================
  // HORAIRES ET DEPARTURES
  // ===============================

  getNextDepartures(stopId, limit = 20, fromTime = null) {
    const db = this.openConnection();
    
    // Si pas de fromTime spécifié, utiliser l'heure actuelle
    if (!fromTime) {
      const now = new Date();
      fromTime = now.toTimeString().slice(0, 8); // Format HH:MM:SS
    }
    
    const sql = `
      SELECT 
        st.departure_time,
        st.arrival_time,
        r.route_short_name,
        r.route_long_name,
        r.route_type,
        t.trip_headsign,
        t.trip_id,
        r.route_id,
        a.agency_name
      FROM stop_times st
      INNER JOIN trips t ON st.trip_id = t.trip_id
      INNER JOIN routes r ON t.route_id = r.route_id
      LEFT JOIN agency a ON r.agency_id = a.agency_id
      WHERE st.stop_id = ?
        AND st.departure_time >= ?
      ORDER BY st.departure_time
      LIMIT ?
    `;
    
    return db.prepare(sql).all(stopId, fromTime, limit);
  }

  getTripDetails(tripId) {
    const db = this.openConnection();
    
    const sql = `
      SELECT 
        t.*,
        r.route_short_name,
        r.route_long_name,
        r.route_type,
        a.agency_name
      FROM trips t
      INNER JOIN routes r ON t.route_id = r.route_id
      LEFT JOIN agency a ON r.agency_id = a.agency_id
      WHERE t.trip_id = ?
    `;
    
    return db.prepare(sql).get(tripId);
  }

  getTripStops(tripId) {
    const db = this.openConnection();
    
    const sql = `
      SELECT 
        st.*,
        s.stop_name,
        s.stop_code,
        s.stop_lat,
        s.stop_lon
      FROM stop_times st
      INNER JOIN stops s ON st.stop_id = s.stop_id
      WHERE st.trip_id = ?
      ORDER BY st.stop_sequence
    `;
    
    return db.prepare(sql).all(tripId);
  }

  // ===============================
  // STATISTIQUES
  // ===============================

  getDatasetStats() {
    const db = this.openConnection();
    
    const stats = {
      agencies: db.prepare('SELECT COUNT(*) as count FROM agency').get().count,
      routes: db.prepare('SELECT COUNT(*) as count FROM routes').get().count,
      stops: db.prepare('SELECT COUNT(*) as count FROM stops').get().count,
      trips: db.prepare('SELECT COUNT(*) as count FROM trips').get().count,
      stopTimes: db.prepare('SELECT COUNT(*) as count FROM stop_times').get().count,
    };

    // Statistiques par type de route
    const routeTypes = db.prepare(`
      SELECT 
        route_type, 
        COUNT(*) as count 
      FROM routes 
      GROUP BY route_type 
      ORDER BY count DESC
    `).all();

    stats.routeTypes = routeTypes;

    return stats;
  }

  // ===============================
  // UTILITAIRES
  // ===============================

  getRouteTypeName(routeType) {
    const types = {
      0: 'Tram, Streetcar',
      1: 'Subway, Metro',  
      2: 'Rail',
      3: 'Bus',
      4: 'Ferry',
      5: 'Cable Tram',
      6: 'Aerial Lift',
      7: 'Funicular',
      11: 'Trolleybus',
      12: 'Monorail'
    };
    return types[routeType] || `Type ${routeType}`;
  }

  // Valider que la base est utilisable
  validateDatabase() {
    const db = this.openConnection();
    
    try {
      const tables = ['agency', 'routes', 'stops', 'trips', 'stop_times'];
      const results = {};
      
      for (const table of tables) {
        const count = db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get().count;
        results[table] = count;
      }
      
      return {
        valid: true,
        tables: results
      };
    } catch (error) {
      return {
        valid: false,
        error: error.message
      };
    }
  }
}

module.exports = GTFSQueryService;