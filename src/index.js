const express = require('express');
const GTFSDownloader = require('./services/gtfsDownloader');
const path = require('path');
const fs = require('fs-extra');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware pour parser JSON
app.use(express.json());

// Configuration du dossier de stockage
const STORAGE_DIR = path.join(__dirname, '../data/gtfs');

// S'assurer que le dossier existe
fs.ensureDirSync(STORAGE_DIR);

// Initialiser le service de téléchargement
const gtfsDownloader = new GTFSDownloader(STORAGE_DIR);

// Route pour télécharger un fichier GTFS
app.post('/download', async (req, res) => {
  try {
    const { url, name } = req.body;
    
    if (!url) {
      return res.status(400).json({ 
        error: 'URL requise' 
      });
    }

    console.log(`Début du téléchargement: ${url}`);
    
    const result = await gtfsDownloader.downloadAndExtract(url, name);
    
    res.json({
      success: true,
      message: 'Téléchargement et extraction réussis',
      data: result
    });
    
  } catch (error) {
    console.error('Erreur lors du téléchargement:', error);
    res.status(500).json({
      error: 'Erreur lors du téléchargement',
      details: error.message
    });
  }
});

// Route pour lister les fichiers GTFS téléchargés
app.get('/gtfs', async (req, res) => {
  try {
    const datasets = await gtfsDownloader.listDatasets();
    res.json({
      success: true,
      datasets: datasets
    });
  } catch (error) {
    console.error('Erreur lors de la lecture:', error);
    res.status(500).json({
      error: 'Erreur lors de la lecture des datasets',
      details: error.message
    });
  }
});

// Route pour obtenir les détails d'un dataset
app.get('/gtfs/:datasetId', async (req, res) => {
  try {
    const { datasetId } = req.params;
    const details = await gtfsDownloader.getDatasetDetails(datasetId);
    
    if (!details) {
      return res.status(404).json({
        error: 'Dataset non trouvé'
      });
    }
    
    res.json({
      success: true,
      dataset: details
    });
  } catch (error) {
    console.error('Erreur lors de la lecture des détails:', error);
    res.status(500).json({
      error: 'Erreur lors de la lecture des détails',
      details: error.message
    });
  }
});

// Route pour obtenir uniquement l'analyse d'un dataset
app.get('/gtfs/:datasetId/analysis', async (req, res) => {
  try {
    const { datasetId } = req.params;
    const details = await gtfsDownloader.getDatasetDetails(datasetId);
    
    if (!details) {
      return res.status(404).json({
        error: 'Dataset non trouvé'
      });
    }
    
    res.json({
      success: true,
      datasetId: datasetId,
      analysis: details.analysis || null
    });
  } catch (error) {
    console.error('Erreur lors de la lecture de l\'analyse:', error);
    res.status(500).json({
      error: 'Erreur lors de la lecture de l\'analyse',
      details: error.message
    });
  }
});

// Route pour supprimer un dataset
app.delete('/gtfs/:datasetId', async (req, res) => {
  try {
    const { datasetId } = req.params;
    await gtfsDownloader.deleteDataset(datasetId);
    
    res.json({
      success: true,
      message: 'Dataset supprimé avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de la suppression:', error);
    res.status(500).json({
      error: 'Erreur lors de la suppression',
      details: error.message
    });
  }
});

app.listen(PORT, () => {
  console.log(`Serveur démarré sur le port ${PORT}`);
  console.log(`Stockage GTFS: ${STORAGE_DIR}`);
});
