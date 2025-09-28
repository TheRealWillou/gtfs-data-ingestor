#!/usr/bin/env node

const GTFSDownloader = require('../src/services/gtfsDownloader');
const GTFSAnalyzer = require('../src/services/gtfsAnalyzer'); // <-- AJOUT
const path = require('path');

// Configuration
const STORAGE_DIR = path.join(__dirname, '../data/gtfs');
const gtfsDownloader = new GTFSDownloader(STORAGE_DIR);
const analyzer = new GTFSAnalyzer(); // <-- AJOUT

async function reanalyzeDataset(datasetId) {
  try {
    console.log(`Ré-analyse du dataset: ${datasetId}`);
    
    // Récupérer les détails du dataset
    const details = await gtfsDownloader.getDatasetDetails(datasetId);
    
    if (!details) {
      console.error('Dataset non trouvé!');
      return;
    }

    console.log(`Dataset trouvé: ${details.name}`);
    
    // Ré-analyser
    const analysis = await analyzer.analyzeDataset(details.extractedPath); // <-- MODIFICATION
    
    // Mettre à jour les métadonnées
    details.analysis = analysis;
    details.lastAnalysis = new Date().toISOString();
    
    // Sauvegarder
    const fs = require('fs-extra');
    const datasetDir = path.dirname(details.extractedPath);
    const metadataPath = path.join(datasetDir, 'metadata.json');
    await fs.writeJSON(metadataPath, details, { spaces: 2 });
    
    console.log('Ré-analyse terminée avec succès!');
    
    // Afficher un résumé
    console.log('\n--- RÉSUMÉ ---');
    console.log(`Validation: ${analysis.validation.valid ? '✅ Valide' : '❌ Erreurs'}`);
    console.log(`Agences: ${analysis.dataStats.agencies}`);
    console.log(`Routes: ${analysis.dataStats.routes}`);
    console.log(`Arrêts: ${analysis.dataStats.stops}`);
    console.log(`Voyages: ${analysis.dataStats.trips}`);
    console.log(`Horaires: ${analysis.dataStats.stopTimes}`);
    console.log(`Score qualité: ${analysis.qualityChecks.score}/100`);
    
  } catch (error) {
    console.error('Erreur lors de la ré-analyse:', error);
  }
}

// Récupérer l'ID depuis les arguments de la ligne de commande
const datasetId = process.argv[2];

if (!datasetId) {
  console.error('Usage: node scripts/reanalyze.js <datasetId>');
  console.error('Pour obtenir les IDs: curl http://localhost:3000/gtfs');
  process.exit(1);
}

reanalyzeDataset(datasetId);