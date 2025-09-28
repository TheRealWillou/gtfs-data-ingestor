const fs = require('fs-extra');
const path = require('path');
const csv = require('csv-parser');

class GTFSAnalyzer {
  constructor() {
    // Fichiers GTFS obligatoires selon le standard
    this.requiredFiles = [
      'agency.txt',
      'stops.txt', 
      'routes.txt',
      'trips.txt',
      'stop_times.txt'
    ];

    // Fichiers GTFS optionnels communs
    this.optionalFiles = [
      'calendar.txt',
      'calendar_dates.txt',
      'fare_attributes.txt',
      'fare_rules.txt',
      'shapes.txt',
      'frequencies.txt',
      'transfers.txt',
      'feed_info.txt'
    ];
  }

  async analyzeDataset(extractedPath) {
    console.log(`Début de l'analyse: ${extractedPath}`);
    
    const analysis = {
      validation: await this.validateStructure(extractedPath),
      fileStats: await this.getFileStats(extractedPath),
      dataStats: await this.getDataStats(extractedPath),
      qualityChecks: await this.performQualityChecks(extractedPath)
    };

    console.log('Analyse terminée');
    return analysis;
  }

  async validateStructure(extractedPath) {
    const validation = {
      valid: true,
      errors: [],
      warnings: [],
      presentFiles: [],
      missingRequired: [],
      missingOptional: []
    };

    try {
      const files = await fs.readdir(extractedPath);
      const txtFiles = files.filter(f => f.endsWith('.txt'));
      
      validation.presentFiles = txtFiles;

      // Vérifier les fichiers obligatoires
      for (const required of this.requiredFiles) {
        if (!txtFiles.includes(required)) {
          validation.missingRequired.push(required);
          validation.errors.push(`Fichier obligatoire manquant: ${required}`);
          validation.valid = false;
        }
      }

      // Vérifier les fichiers optionnels
      for (const optional of this.optionalFiles) {
        if (!txtFiles.includes(optional)) {
          validation.missingOptional.push(optional);
        }
      }

      // Vérifier les en-têtes des fichiers présents
      for (const file of txtFiles) {
        try {
          const headerValidation = await this.validateFileHeaders(extractedPath, file);
          if (!headerValidation.valid) {
            validation.errors.push(`${file}: ${headerValidation.error}`);
            validation.valid = false;
          }
        } catch (error) {
          validation.warnings.push(`Impossible de valider les en-têtes de ${file}: ${error.message}`);
        }
      }

    } catch (error) {
      validation.valid = false;
      validation.errors.push(`Erreur lors de la validation: ${error.message}`);
    }

    return validation;
  }

  async validateFileHeaders(extractedPath, filename) {
    const filePath = path.join(extractedPath, filename);
    
    return new Promise((resolve) => {
      const stream = fs.createReadStream(filePath);
      let headerRead = false;
      
      stream.pipe(csv())
        .on('headers', (headers) => {
          if (!headerRead) {
            headerRead = true;
            resolve(this.validateHeadersForFile(filename, headers));
          }
        })
        .on('error', (error) => {
          resolve({ valid: false, error: error.message });
        })
        .on('end', () => {
          if (!headerRead) {
            resolve({ valid: false, error: 'Aucun en-tête trouvé' });
          }
        });
    });
  }

  validateHeadersForFile(filename, headers) {
    const requiredHeaders = {
      'agency.txt': ['agency_id', 'agency_name', 'agency_url', 'agency_timezone'],
      'stops.txt': ['stop_id', 'stop_name', 'stop_lat', 'stop_lon'],
      'routes.txt': ['route_id', 'route_short_name', 'route_long_name', 'route_type'],
      'trips.txt': ['route_id', 'service_id', 'trip_id'],
      'stop_times.txt': ['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence']
    };

    const required = requiredHeaders[filename];
    if (!required) {
      return { valid: true }; // Fichier non standard, on accepte
    }

    const missing = required.filter(h => !headers.includes(h));
    if (missing.length > 0) {
      return { valid: false, error: `Colonnes manquantes: ${missing.join(', ')}` };
    }

    return { valid: true };
  }

  async getFileStats(extractedPath) {
    const stats = {};
    
    try {
      const files = await fs.readdir(extractedPath);
      const txtFiles = files.filter(f => f.endsWith('.txt'));
      
      for (const file of txtFiles) {
        const filePath = path.join(extractedPath, file);
        const fileStat = await fs.stat(filePath);
        
        stats[file] = {
          size: fileStat.size,
          sizeHuman: this.formatBytes(fileStat.size),
          lineCount: await this.countLines(filePath),
          lastModified: fileStat.mtime
        };
      }
    } catch (error) {
      console.error('Erreur lors du calcul des stats de fichiers:', error);
    }

    return stats;
  }

  async getDataStats(extractedPath) {
    const stats = {
      agencies: 0,
      routes: 0,
      stops: 0,
      trips: 0,
      stopTimes: 0,
      serviceIds: new Set(),
      routeTypes: {},
      coordinates: { minLat: null, maxLat: null, minLon: null, maxLon: null }
    };

    try {
      // Analyser agency.txt
      if (await fs.pathExists(path.join(extractedPath, 'agency.txt'))) {
        stats.agencies = await this.countRecords(extractedPath, 'agency.txt');
      }

      // Analyser routes.txt
      if (await fs.pathExists(path.join(extractedPath, 'routes.txt'))) {
        const routeStats = await this.analyzeRoutes(extractedPath);
        stats.routes = routeStats.count;
        stats.routeTypes = routeStats.types;
      }

      // Analyser stops.txt  
      if (await fs.pathExists(path.join(extractedPath, 'stops.txt'))) {
        const stopStats = await this.analyzeStops(extractedPath);
        stats.stops = stopStats.count;
        stats.coordinates = stopStats.coordinates;
      }

      // Analyser trips.txt
      if (await fs.pathExists(path.join(extractedPath, 'trips.txt'))) {
        const tripStats = await this.analyzeTrips(extractedPath);
        stats.trips = tripStats.count;
        stats.serviceIds = tripStats.serviceIds;
      }

      // Analyser stop_times.txt
      if (await fs.pathExists(path.join(extractedPath, 'stop_times.txt'))) {
        stats.stopTimes = await this.countRecords(extractedPath, 'stop_times.txt');
      }

    } catch (error) {
      console.error('Erreur lors du calcul des stats de données:', error);
    }

    return {
      ...stats,
      serviceIds: stats.serviceIds.size // Convertir Set en nombre
    };
  }

  async analyzeRoutes(extractedPath) {
    const routeTypes = {};
    let count = 0;

    return new Promise((resolve, reject) => {
      const filePath = path.join(extractedPath, 'routes.txt');
      
      fs.createReadStream(filePath)
        .pipe(csv())
        .on('data', (row) => {
          count++;
          const type = row.route_type;
          if (type) {
            const typeName = this.getRouteTypeName(type);
            routeTypes[typeName] = (routeTypes[typeName] || 0) + 1;
          }
        })
        .on('end', () => {
          resolve({ count, types: routeTypes });
        })
        .on('error', reject);
    });
  }

  async analyzeStops(extractedPath) {
    let count = 0;
    const coordinates = { minLat: null, maxLat: null, minLon: null, maxLon: null };

    return new Promise((resolve, reject) => {
      const filePath = path.join(extractedPath, 'stops.txt');
      
      fs.createReadStream(filePath)
        .pipe(csv())
        .on('data', (row) => {
          count++;
          
          const lat = parseFloat(row.stop_lat);
          const lon = parseFloat(row.stop_lon);
          
          if (!isNaN(lat) && !isNaN(lon)) {
            if (coordinates.minLat === null || lat < coordinates.minLat) coordinates.minLat = lat;
            if (coordinates.maxLat === null || lat > coordinates.maxLat) coordinates.maxLat = lat;
            if (coordinates.minLon === null || lon < coordinates.minLon) coordinates.minLon = lon;
            if (coordinates.maxLon === null || lon > coordinates.maxLon) coordinates.maxLon = lon;
          }
        })
        .on('end', () => {
          resolve({ count, coordinates });
        })
        .on('error', reject);
    });
  }

  async analyzeTrips(extractedPath) {
    let count = 0;
    const serviceIds = new Set();

    return new Promise((resolve, reject) => {
      const filePath = path.join(extractedPath, 'trips.txt');
      
      fs.createReadStream(filePath)
        .pipe(csv())
        .on('data', (row) => {
          count++;
          if (row.service_id) {
            serviceIds.add(row.service_id);
          }
        })
        .on('end', () => {
          resolve({ count, serviceIds });
        })
        .on('error', reject);
    });
  }

  async performQualityChecks(extractedPath) {
    const checks = {
      score: 100,
      issues: [],
      recommendations: []
    };

    // Vérifier la taille des fichiers
    const fileStats = await this.getFileStats(extractedPath);
    
    if (fileStats['stop_times.txt'] && fileStats['stop_times.txt'].size === 0) {
      checks.issues.push('Le fichier stop_times.txt est vide');
      checks.score -= 20;
    }

    if (fileStats['stops.txt'] && fileStats['stops.txt'].lineCount < 10) {
      checks.issues.push('Très peu d\'arrêts définis');
      checks.score -= 10;
    }

    // Vérifier la présence de fichiers optionnels utiles
    if (!await fs.pathExists(path.join(extractedPath, 'shapes.txt'))) {
      checks.recommendations.push('Ajouter shapes.txt pour améliorer la visualisation des trajets');
    }

    if (!await fs.pathExists(path.join(extractedPath, 'calendar.txt'))) {
      checks.recommendations.push('Ajouter calendar.txt pour une meilleure gestion des horaires');
    }

    return checks;
  }

  // Utilitaires

  getRouteTypeName(routeType) {
    const types = {
      '0': 'Tram, Streetcar',
      '1': 'Subway, Metro',
      '2': 'Rail',
      '3': 'Bus',
      '4': 'Ferry',
      '5': 'Cable Tram',
      '6': 'Aerial Lift',
      '7': 'Funicular',
      '11': 'Trolleybus',
      '12': 'Monorail'
    };
    return types[routeType] || `Type ${routeType}`;
  }

  async countLines(filePath) {
    return new Promise((resolve, reject) => {
      let lineCount = 0;
      fs.createReadStream(filePath)
        .on('data', (buffer) => {
          let idx = -1;
          lineCount--; // Because the loop will run once for idx=-1
          do {
            idx = buffer.indexOf(10, idx + 1);
            lineCount++;
          } while (idx !== -1);
        })
        .on('end', () => {
          resolve(lineCount);
        })
        .on('error', reject);
    });
  }

  async countRecords(extractedPath, filename) {
    const filePath = path.join(extractedPath, filename);
    const lineCount = await this.countLines(filePath);
    return Math.max(0, lineCount - 1); // -1 pour l'en-tête
  }

  formatBytes(bytes, decimals = 2) {
    if (bytes === 0) return '0 Bytes';
    
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  }
}

module.exports = GTFSAnalyzer;