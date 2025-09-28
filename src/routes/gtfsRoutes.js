const express = require('express');
const GTFSQueryService = require('../services/gtfsQueryService');
const router = express.Router();

// Middleware pour vérifier l'existence du dataset et initialiser le service de requête
const initializeQueryService = async (req, res, next) => {
  try {
    const { datasetId } = req.params;
    const gtfsDownloader = req.app.locals.gtfsDownloader;
    
    const details = await gtfsDownloader.getDatasetDetails(datasetId);
    
    if (!details) {
      return res.status(404).json({
        error: 'Dataset non trouvé'
      });
    }
    
    if (!details.dbPath) {
      return res.status(400).json({
        error: 'Base de données non disponible pour ce dataset'
      });
    }
    
    req.queryService = new GTFSQueryService(details.dbPath);
    req.datasetDetails = details;
    next();
  } catch (error) {
    console.error('Erreur lors de l\'initialisation du service de requête:', error);
    res.status(500).json({
      error: 'Erreur interne',
      details: error.message
    });
  }
};

// ===============================
// ROUTES POUR LES STOPS (GARES)
// ===============================

// Rechercher des gares
router.get('/:datasetId/stops', initializeQueryService, async (req, res) => {
  try {
    const { q: query, lat, lon, radius, limit } = req.query;
    let results;
    
    if (lat && lon) {
      // Recherche géographique
      const radiusKm = parseFloat(radius) || 5;
      const maxResults = parseInt(limit) || 20;
      results = req.queryService.getStopsNearby(parseFloat(lat), parseFloat(lon), radiusKm, maxResults);
    } else if (query) {
      // Recherche textuelle
      const maxResults = parseInt(limit) || 50;
      results = req.queryService.searchStops(query, maxResults);
    } else {
      return res.status(400).json({
        error: 'Paramètre requis: q (recherche textuelle) ou lat/lon (recherche géographique)'
      });
    }
    
    res.json({
      success: true,
      count: results.length,
      stops: results
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

// Détails d'une gare spécifique
router.get('/:datasetId/stops/:stopId', initializeQueryService, async (req, res) => {
  try {
    const { stopId } = req.params;
    const stop = req.queryService.getStopById(stopId);
    
    if (!stop) {
      return res.status(404).json({
        error: 'Gare non trouvée'
      });
    }
    
    res.json({
      success: true,
      stop: stop
    });
  } catch (error) {
    console.error('Erreur lors de la récupération de la gare:', error);
    res.status(500).json({
      error: 'Erreur lors de la récupération',
      details: error.message
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

// Routes desservant une gare
router.get('/:datasetId/stops/:stopId/routes', initializeQueryService, async (req, res) => {
  try {
    const { stopId } = req.params;
    const { limit } = req.query;
    const maxResults = parseInt(limit) || 50;
    
    const routes = req.queryService.getRoutesByStop(stopId, maxResults);
    
    res.json({
      success: true,
      stopId: stopId,
      count: routes.length,
      routes: routes
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des routes:', error);
    res.status(500).json({
      error: 'Erreur lors de la récupération',
      details: error.message
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

// Prochains départs d'une gare
router.get('/:datasetId/stops/:stopId/departures', initializeQueryService, async (req, res) => {
  try {
    const { stopId } = req.params;
    const { limit, from } = req.query;
    const maxResults = parseInt(limit) || 20;
    
    const departures = req.queryService.getNextDepartures(stopId, maxResults, from);
    
    res.json({
      success: true,
      stopId: stopId,
      fromTime: from || 'now',
      count: departures.length,
      departures: departures
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des départs:', error);
    res.status(500).json({
      error: 'Erreur lors de la récupération',
      details: error.message
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

// ===============================
// ROUTES POUR LES ROUTES (LIGNES)
// ===============================

// Rechercher des lignes
router.get('/:datasetId/routes', initializeQueryService, async (req, res) => {
  try {
    const { q: query, type, limit } = req.query;
    const maxResults = parseInt(limit) || 50;
    let results;
    
    if (type) {
      // Filtrer par type de transport
      results = req.queryService.getRoutesByType(parseInt(type), maxResults);
    } else if (query) {
      // Recherche textuelle
      results = req.queryService.searchRoutes(query, maxResults);
    } else {
      // Toutes les routes (avec limite)
      results = req.queryService.getRoutesByType(2, maxResults); // Type 2 = Rail par défaut
    }
    
    res.json({
      success: true,
      count: results.length,
      routes: results
    });
  } catch (error) {
    console.error('Erreur lors de la recherche de routes:', error);
    res.status(500).json({
      error: 'Erreur lors de la recherche',
      details: error.message
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

// Détails d'une ligne spécifique
router.get('/:datasetId/routes/:routeId', initializeQueryService, async (req, res) => {
  try {
    const { routeId } = req.params;
    const route = req.queryService.getRouteById(routeId);
    
    if (!route) {
      return res.status(404).json({
        error: 'Ligne non trouvée'
      });
    }
    
    res.json({
      success: true,
      route: route
    });
  } catch (error) {
    console.error('Erreur lors de la récupération de la ligne:', error);
    res.status(500).json({
      error: 'Erreur lors de la récupération',
      details: error.message
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

// Gares desservies par une ligne
router.get('/:datasetId/routes/:routeId/stops', initializeQueryService, async (req, res) => {
  try {
    const { routeId } = req.params;
    const { limit } = req.query;
    const maxResults = parseInt(limit) || 100;
    
    const stops = req.queryService.getStopsByRoute(routeId, maxResults);
    
    res.json({
      success: true,
      routeId: routeId,
      count: stops.length,
      stops: stops
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des gares:', error);
    res.status(500).json({
      error: 'Erreur lors de la récupération',
      details: error.message
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

// ===============================
// ROUTES POUR LES TRIPS (VOYAGES)
// ===============================

// Détails d'un voyage
router.get('/:datasetId/trips/:tripId', initializeQueryService, async (req, res) => {
  try {
    const { tripId } = req.params;
    const trip = req.queryService.getTripDetails(tripId);
    
    if (!trip) {
      return res.status(404).json({
        error: 'Voyage non trouvé'
      });
    }
    
    res.json({
      success: true,
      trip: trip
    });
  } catch (error) {
    console.error('Erreur lors de la récupération du voyage:', error);
    res.status(500).json({
      error: 'Erreur lors de la récupération',
      details: error.message
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

// Arrêts d'un voyage (itinéraire complet)
router.get('/:datasetId/trips/:tripId/stops', initializeQueryService, async (req, res) => {
  try {
    const { tripId } = req.params;
    const stops = req.queryService.getTripStops(tripId);
    
    res.json({
      success: true,
      tripId: tripId,
      count: stops.length,
      stops: stops
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des arrêts du voyage:', error);
    res.status(500).json({
      error: 'Erreur lors de la récupération',
      details: error.message
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

// ===============================
// STATISTIQUES
// ===============================

// Statistiques générales du dataset
router.get('/:datasetId/stats', initializeQueryService, async (req, res) => {
  try {
    const stats = req.queryService.getDatasetStats();
    
    // Enrichir avec les noms des types de transport
    stats.routeTypes = stats.routeTypes.map(rt => ({
      ...rt,
      type_name: req.queryService.getRouteTypeName(rt.route_type)
    }));
    
    res.json({
      success: true,
      stats: stats
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des statistiques:', error);
    res.status(500).json({
      error: 'Erreur lors de la récupération',
      details: error.message
    });
  } finally {
    if (req.queryService) {
      req.queryService.closeConnection();
    }
  }
});

module.exports = router;