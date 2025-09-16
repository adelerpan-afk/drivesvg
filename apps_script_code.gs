/**
 * Google Apps Script Web App untuk Galeri SVG
 * - List file dalam folder Drive
 * - Counter unduhan (Spreadsheet)
 * - Endpoint RAW (kirim isi SVG dengan CORS)
 * - Endpoint HIT (increment tanpa redirect)
 * - Endpoint DL (increment + redirect ke Google Drive)
 */

// ====== KONFIGURASI ======
const CONFIG = {
  FOLDER_ID: '1HJMFQzyD9d9NrKKgKEqcw2dr4Np-Scb6',
  USE_SHEET: true,
  SHEET_ID: '1s75PycSV2r6sYJDx6uX4anhrz9_r70PUlTeGJfw8qtE',
  CACHE_MAX_AGE: 300, // 5 minutes in seconds
  THUMBNAIL_WIDTH: 300,
  THUMBNAIL_HEIGHT: 300
};

// ====== STORAGE (Spreadsheet) ======
function getDownloadStore() {
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  let sheet = ss.getSheetByName('downloads');
  
  if (!sheet) {
    sheet = ss.insertSheet('downloads');
    sheet.appendRow(['fileId', 'count', 'lastUpdated']);
  }
  
  // Ensure headers if sheet is empty
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['fileId', 'count', 'lastUpdated']);
  }

  function findRowIndex(fileId) {
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === fileId) return i + 1; // 1-based row index
    }
    return -1;
  }

  return {
    get: function(fileId) {
      const rowIndex = findRowIndex(fileId);
      if (rowIndex > 0) {
        return Number(sheet.getRange(rowIndex, 2).getValue() || 0);
      }
      return 0;
    },
    
    increment: function(fileId) {
      const rowIndex = findRowIndex(fileId);
      const now = new Date();
      
      if (rowIndex > 0) {
        const currentCount = Number(sheet.getRange(rowIndex, 2).getValue() || 0);
        const newCount = currentCount + 1;
        
        sheet.getRange(rowIndex, 2).setValue(newCount);
        sheet.getRange(rowIndex, 3).setValue(now.toISOString());
        
        return newCount;
      } else {
        sheet.appendRow([fileId, 1, now.toISOString()]);
        return 1;
      }
    }
  };
}

// ====== UTIL CORS ======
function withCors(response, contentType) {
  if (contentType) {
    response.setHeader('Content-Type', contentType);
  }
  
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  
  return response;
}

function handleOptions() {
  return withCors(ContentService.createTextOutput(''), 'text/plain');
}

// ====== LIST FILES ======
function doList() {
  try {
    const folder = DriveApp.getFolderById(CONFIG.FOLDER_ID);
    if (!folder) {
      throw new Error('Folder tidak ditemukan');
    }
    
    const files = folder.getFilesByType(MimeType.SVG);
    const result = [];
    const downloadStore = CONFIG.USE_SHEET ? getDownloadStore() : null;
    
    while (files.hasNext()) {
      const file = files.next();
      const id = file.getId();
      
      // Generate thumbnail URL
      const thumbnail = `https://drive.google.com/thumbnail?sz=w${CONFIG.THUMBNAIL_WIDTH}-h${CONFIG.THUMBNAIL_HEIGHT}&id=${id}`;
      
      result.push({
        id: id,
        name: file.getName(),
        mimeType: file.getMimeType(),
        size: file.getSize(),
        thumb: thumbnail,
        downloads: downloadStore ? downloadStore.get(id) : 0
      });
    }
    
    // Sort by name
    result.sort((a, b) => a.name.localeCompare(b.name));
    
    const response = ContentService.createTextOutput(JSON.stringify({
      files: result,
      count: result.length,
      timestamp: new Date().toISOString()
    }));
    
    return withCors(response, 'application/json');
  } catch (error) {
    console.error('Error in doList:', error);
    const response = ContentService.createTextOutput(JSON.stringify({
      error: error.message,
      files: [],
      count: 0
    }));
    
    response.setStatusCode(500);
    return withCors(response, 'application/json');
  }
}

// ====== GET RAW SVG CONTENT ======
function doRaw(e) {
  try {
    if (!e.parameter.id) {
      throw new Error('Parameter id diperlukan');
    }
    
    const file = DriveApp.getFileById(e.parameter.id);
    if (!file || file.getMimeType() !== MimeType.SVG) {
      throw new Error('File SVG tidak ditemukan');
    }
    
    const content = file.getBlob().getDataAsString();
    const response = ContentService.createTextOutput(content);
    
    return withCors(response, 'image/svg+xml');
  } catch (error) {
    console.error('Error in doRaw:', error);
    const response = ContentService.createTextOutput(error.message);
    response.setStatusCode(404);
    return withCors(response, 'text/plain');
  }
}

// ====== INCREMENT DOWNLOAD COUNT ======
function doHit(e) {
  try {
    if (!CONFIG.USE_SHEET) {
      return withCors(ContentService.createTextOutput('OK'), 'text/plain');
    }
    
    if (!e.parameter.id) {
      throw new Error('Parameter id diperlukan');
    }
    
    const downloadStore = getDownloadStore();
    const newCount = downloadStore.increment(e.parameter.id);
    
    const response = ContentService.createTextOutput(JSON.stringify({
      id: e.parameter.id,
      count: newCount,
      success: true
    }));
    
    return withCors(response, 'application/json');
  } catch (error) {
    console.error('Error in doHit:', error);
    const response = ContentService.createTextOutput(JSON.stringify({
      error: error.message,
      success: false
    }));
    
    response.setStatusCode(500);
    return withCors(response, 'application/json');
  }
}

// ====== DOWNLOAD REDIRECT ======
function doDl(e) {
  try {
    if (!e.parameter.id) {
      throw new Error('Parameter id diperlukan');
    }
    
    const file = DriveApp.getFileById(e.parameter.id);
    if (!file || file.getMimeType() !== MimeType.SVG) {
      throw new Error('File SVG tidak ditemukan');
    }
    
    // Increment counter (if enabled)
    if (CONFIG.USE_SHEET) {
      const downloadStore = getDownloadStore();
      downloadStore.increment(e.parameter.id);
    }
    
    // Redirect to Google Drive download URL
    const downloadUrl = `https://drive.google.com/uc?export=download&id=${e.parameter.id}`;
    return HtmlService.createHtmlOutput(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta http-equiv="refresh" content="0;url=${downloadUrl}">
          <script>window.location.href = "${downloadUrl}";</script>
        </head>
        <body>
          <p>Mengalihkan ke file download...</p>
          <a href="${downloadUrl}">Klik di sini jika tidak otomatis teralihkan</a>
        </body>
      </html>
    `);
  } catch (error) {
    console.error('Error in doDl:', error);
    return withCors(
      ContentService.createTextOutput(error.message),
      'text/plain'
    ).setStatusCode(404);
  }
}

// ====== MAIN DOGET ======
function doGet(e) {
  // Handle CORS preflight
  if (e.parameter.action === 'options') {
    return handleOptions();
  }
  
  // Route requests
  switch (e.parameter.action) {
    case 'list':
      return doList();
    case 'raw':
      return doRaw(e);
    case 'hit':
      return doHit(e);
    case 'dl':
      return doDl(e);
    default:
      const response = ContentService.createTextOutput('Action tidak valid. Gunakan: list, raw, hit, dl');
      response.setStatusCode(400);
      return withCors(response, 'text/plain');
  }
}