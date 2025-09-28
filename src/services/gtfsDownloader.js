const axios = require('axios');
const fs = require('fs-extra');
const path = require('path');
const yauzl = require('yauzl');
const { v4: uuidv4 } = require('uuid');
const GTFSAnalyzer = require('./gtfsAnalyzer');

class GTFSDownloader {
  constructor(storageDir) {
    this.storageDir = storageDir;
    this.ensureDirectoryExists();
  }

  ensureDirectoryExists() {
    fs.ensureDirSync(this.storageDir);
  }

  async downloadAndExtract(url, customName = null) {
    try {
      // Générer un ID unique pour ce dataset
      const datasetId = uuidv4();
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      
      // Déterminer le nom du dataset
      let datasetName;
      if (customName) {
        datasetName = customName.replace(/[^a-zA-Z0-9\-_]/g, '_');
      } else {
        // Extraire le nom depuis l'URL
        const urlPath = new URL(url).pathname;
        const fileName = path.basename(urlPath, '.zip') || 'gtfs_dataset';
        datasetName = fileName.replace(/[^a-zA-Z0-9\-_]/g, '_');
      }

      // Créer le dossier pour ce dataset
      const datasetDir = path.join(this.storageDir, `${datasetName}_${timestamp}_${datasetId.slice(0, 8)}`);
      await fs.ensureDir(datasetDir);

      console.log(`Téléchargement depuis: ${url}`);
      console.log(`Sauvegarde dans: ${datasetDir}`);

      // Télécharger le fichier ZIP
      const zipPath = path.join(datasetDir, 'gtfs.zip');
      await this.downloadFile(url, zipPath);

      // Extraire le ZIP
      const extractDir = path.join(datasetDir, 'extracted');
      await this.extractZip(zipPath, extractDir);

      // Créer le fichier de métadonnées
      const metadata = {
        id: datasetId,
        name: datasetName,
        originalUrl: url,
        downloadDate: new Date().toISOString(),
        zipPath: zipPath,
        extractedPath: extractDir,
        files: await this.listGTFSFiles(extractDir),
        analysis: analysis
      };

      const metadataPath = path.join(datasetDir, 'metadata.json');
      await fs.writeJSON(metadataPath, metadata, { spaces: 2 });

      console.log(`Téléchargement terminé: ${datasetDir}`);

      return {
        datasetId,
        name: datasetName,
        path: datasetDir,
        files: metadata.files
      };

    } catch (error) {
      console.error('Erreur dans downloadAndExtract:', error);
      throw error;
    }
  }

  async downloadFile(url, destination) {
    const response = await axios({
      method: 'GET',
      url: url,
      responseType: 'stream',
      timeout: 30000, // 30 secondes
    });

    const writer = fs.createWriteStream(destination);
    response.data.pipe(writer);

    return new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });
  }

  async extractZip(zipPath, extractDir) {
    return new Promise((resolve, reject) => {
      yauzl.open(zipPath, { lazyEntries: true }, (err, zipfile) => {
        if (err) return reject(err);

        zipfile.readEntry();
        zipfile.on('entry', (entry) => {
          if (/\/$/.test(entry.fileName)) {
            // C'est un dossier
            zipfile.readEntry();
          } else {
            // C'est un fichier
            const outputPath = path.join(extractDir, entry.fileName);
            
            // S'assurer que le dossier parent existe
            fs.ensureDirSync(path.dirname(outputPath));

            zipfile.openReadStream(entry, (err, readStream) => {
              if (err) return reject(err);
              
              const writeStream = fs.createWriteStream(outputPath);
              readStream.pipe(writeStream);
              
              writeStream.on('close', () => {
                zipfile.readEntry();
              });
              
              writeStream.on('error', reject);
            });
          }
        });

        zipfile.on('end', resolve);
        zipfile.on('error', reject);
      });
    });
  }

  async listGTFSFiles(extractDir) {
    try {
      const files = await fs.readdir(extractDir);
      const gtfsFiles = [];

      for (const file of files) {
        const filePath = path.join(extractDir, file);
        const stats = await fs.stat(filePath);
        
        if (stats.isFile() && file.endsWith('.txt')) {
          gtfsFiles.push({
            name: file,
            size: stats.size,
            path: filePath
          });
        }
      }

      return gtfsFiles;
    } catch (error) {
      console.error('Erreur lors de la lecture des fichiers GTFS:', error);
      return [];
    }
  }

  async listDatasets() {
    try {
      const directories = await fs.readdir(this.storageDir);
      const datasets = [];

      for (const dir of directories) {
        const dirPath = path.join(this.storageDir, dir);
        const stats = await fs.stat(dirPath);
        
        if (stats.isDirectory()) {
          const metadataPath = path.join(dirPath, 'metadata.json');
          
          if (await fs.pathExists(metadataPath)) {
            const metadata = await fs.readJSON(metadataPath);
            datasets.push({
              id: metadata.id,
              name: metadata.name,
              downloadDate: metadata.downloadDate,
              filesCount: metadata.files.length,
              path: dirPath
            });
          }
        }
      }

      return datasets.sort((a, b) => new Date(b.downloadDate) - new Date(a.downloadDate));
    } catch (error) {
      console.error('Erreur lors de la lecture des datasets:', error);
      return [];
    }
  }

  async getDatasetDetails(datasetId) {
    try {
      const datasets = await this.listDatasets();
      const dataset = datasets.find(d => d.id === datasetId);
      
      if (!dataset) {
        return null;
      }

      const metadataPath = path.join(dataset.path, 'metadata.json');
      const metadata = await fs.readJSON(metadataPath);

      return metadata;
    } catch (error) {
      console.error('Erreur lors de la lecture des détails:', error);
      return null;
    }
  }

  async deleteDataset(datasetId) {
    try {
      const datasets = await this.listDatasets();
      const dataset = datasets.find(d => d.id === datasetId);
      
      if (!dataset) {
        throw new Error('Dataset non trouvé');
      }

      await fs.remove(dataset.path);
      console.log(`Dataset supprimé: ${dataset.path}`);
    } catch (error) {
      console.error('Erreur lors de la suppression:', error);
      throw error;
    }
  }
}

module.exports = GTFSDownloader;