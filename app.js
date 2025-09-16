// ==============================
// KONFIGURASI & KONSTANTA
// ==============================
const API_URL = 'https://script.google.com/macros/s/AKfycbwbwJzS3lnP-cRP5P2TaP_F97TXzQAP2H2tJGo9xVzAh6MuccfLyyX4RUXpipyVKX5EJg/exec';
const DEFAULT_PAGE_SIZE = 16;
const MAX_RETRIES = 2;
const REQUEST_TIMEOUT = 15000;

// ==============================
// STATE MANAGEMENT
// ==============================
const state = {
    files: [],
    paging: {
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalPages: 1,
        totalItems: 0
    },
    errorLogs: [],
    isErrorLogVisible: false
};

// ==============================
// UTILITAS DOM
// ==============================
const el = (sel) => document.querySelector(sel);
const els = (sel) => document.querySelectorAll(sel);

function showStatus(msg, type = 'info') {
    const box = el('#status');
    if (!box) return;
    
    box.className = `alert alert-${type}`;
    box.classList.remove('d-none');
    box.textContent = msg;
    
    // Auto-hide info messages after 5 seconds
    if (type === 'info') {
        setTimeout(hideStatus, 5000);
    }
}

function hideStatus() {
    const box = el('#status');
    if (box) box.classList.add('d-none');
}

// ==============================
// LOADER & PROGRESS MANAGEMENT
// ==============================
function showLoader(note = 'Memuat…') {
    const overlay = el('#loader-overlay');
    const text = el('#loader-text');
    const percent = el('#loader-percent');
    const bar = el('#topbar-progress .bar');
    
    if (text) text.textContent = note;
    if (percent) percent.textContent = '0%';
    if (bar) bar.style.width = '0%';
    if (overlay) overlay.classList.remove('hidden');
}

function setProgress(pct = 0, note) {
    const percent = el('#loader-percent');
    const text = el('#loader-text');
    const bar = el('#topbar-progress .bar');
    
    const value = Math.max(0, Math.min(100, Math.round(pct)));
    
    if (percent) percent.textContent = `${value}%`;
    if (typeof note === 'string' && text) text.textContent = note;
    if (bar) bar.style.width = `${value}%`;
}

function hideLoader() {
    const overlay = el('#loader-overlay');
    const bar = el('#topbar-progress .bar');
    
    if (overlay) overlay.classList.add('hidden');
    if (bar) setTimeout(() => bar.style.width = '0%', 200);
}

// ==============================
// ERROR HANDLING & LOGGING
// ==============================
function showErrorDetail(err) {
    const msg = err?.message || err?.name || 'Terjadi kesalahan tidak diketahui';
    showStatus(`Error: ${msg}`, 'danger');
    
    console.error(err);
    
    // Log error dengan timestamp
    state.errorLogs.push({
        time: new Date().toLocaleString('id-ID'),
        error: err
    });
    
    renderErrorLog();
}

function renderErrorLog() {
    const wrap = el('#error-log');
    if (!wrap || !Array.isArray(state.errorLogs)) return;
    
    if (state.errorLogs.length === 0) {
        wrap.innerHTML = '<div class="error-item">Tidak ada error</div>';
        return;
    }
    
    wrap.innerHTML = state.errorLogs.map(e => {
        const msg = e?.error?.message || e?.error?.name || 'Unknown error';
        return `<div class='error-item'>[${e.time}] ${msg}</div>`;
    }).join('');
}

function toggleErrorLog() {
    state.isErrorLogVisible = !state.isErrorLogVisible;
    const errorLog = el('#error-log');
    const toggleBtn = el('#error-log-toggle');
    
    if (errorLog) {
        errorLog.classList.toggle('visible', state.isErrorLogVisible);
    }
    
    if (toggleBtn) {
        toggleBtn.textContent = state.isErrorLogVisible ? 'Sembunyikan Log Error' : 'Tampilkan Log Error';
    }
}

// ==============================
// NETWORK UTILITIES
// ==============================
function buildApiUrl(action, params = {}) {
    const url = new URL(API_URL);
    url.searchParams.set('action', action);
    
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
            url.searchParams.set(key, String(value));
        }
    }
    
    // Cache busting
    url.searchParams.set('_', Date.now().toString());
    
    return url.toString();
}

async function fetchWithRetry(url, options = {}, retries = MAX_RETRIES, timeout = REQUEST_TIMEOUT) {
    for (let attempt = 0; attempt <= retries; attempt++) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort('timeout'), timeout);
        
        try {
            const response = await fetch(url, {
                method: 'GET',
                cache: 'no-store',
                credentials: 'omit',
                signal: controller.signal,
                ...options
            });
            
            clearTimeout(timeoutId);
            
            if (!response.ok) {
                // Retry on server errors
                if (response.status >= 500 && attempt < retries) {
                    await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
                    continue;
                }
                throw new Error(`HTTP ${response.status}`);
            }
            
            return response;
        } catch (error) {
            clearTimeout(timeoutId);
            
            const isAbort = error && (error.name === 'AbortError' || error === 'timeout');
            const isNetworkError = isAbort || (error && error.message && /NetworkError|Failed to fetch/i.test(error.message));
            
            // Retry on network errors
            if (isNetworkError && attempt < retries) {
                await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
                continue;
            }
            
            throw error;
        }
    }
}

async function fetchListWithProgress() {
    const url = buildApiUrl('list');
    const response = await fetchWithRetry(url);
    const contentLength = Number(response.headers.get('Content-Length')) || 0;

    // Progress tracking jika content-length tersedia
    if (response.body && contentLength > 0 && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        let received = 0;
        const chunks = [];
        const decoder = new TextDecoder();

        setProgress(5, 'Mengunduh data…');
        
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            
            chunks.push(value);
            received += value.byteLength;
            setProgress(Math.min(90, (received / contentLength) * 100), 'Mengunduh data…');
        }
        
        const merged = new Uint8Array(chunks.reduce((acc, chunk) => acc + chunk.length, 0));
        let offset = 0;
        
        for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.length;
        }
        
        const text = decoder.decode(merged);
        setProgress(92, 'Memproses…');
        
        try {
            return JSON.parse(text);
        } catch {
            return { files: [] };
        }
    }

    // Fallback tanpa progress tracking
    setProgress(20, 'Mengambil data…');
    let data;
    
    try {
        data = await response.json();
    } catch {
        data = { files: [] };
    }
    
    setProgress(70, 'Memproses…');
    return data;
}

// ==============================
// DATA PROCESSING
// ==============================
function validateFiles(data) {
    const arr = (data && Array.isArray(data.files)) ? data.files : [];
    return arr.filter(file =>
        file &&
        typeof file.id === 'string' &&
        typeof file.name === 'string' &&
        file.name.toLowerCase().endsWith('.svg') &&
        (!file.mimeType || file.mimeType === 'image/svg+xml')
    );
}

function escapeHtml(unsafe) {
    if (typeof unsafe !== 'string') return '';
    return unsafe
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// ==============================
// RENDERING FUNCTIONS
// ==============================
function generateCardHtml(file) {
    const safeName = escapeHtml(file.name || 'tanpa-nama');
    const thumbUrl = (file.thumb && /^https?:/i.test(file.thumb)) 
        ? file.thumb 
        : buildApiUrl('raw', { id: file.id });
    
    const downloads = (typeof file.downloads === 'number' && file.downloads >= 0) 
        ? file.downloads 
        : 0;
    
    return `
    <div class="card" data-id="${file.id}">
        <a class="thumb" aria-label="Pratinjau ${safeName}">
            <img src="${thumbUrl}" alt="${safeName}" loading="lazy"
                 onerror="this.onerror=null; this.src='${buildApiUrl('raw', { id: file.id })}';">
        </a>
        <div class="card-body">
            <div class="title" title="${safeName}">${safeName}</div>
            <div class="btn-row">
                <button class="btn btn-primary" onclick="downloadSVG('${file.id}')">Download SVG</button>
                <button class="btn btn-success" onclick="downloadJPG('${file.id}')">Download JPG</button>
            </div>
            <div class="badge" id="dl-${file.id}">${downloads} unduhan</div>
        </div>
    </div>`;
}

function renderGallery(files) {
    const container = el('#gallery');
    if (!container) return;
    
    if (!files || files.length === 0) {
        container.innerHTML = `
            <div class="card" style="grid-column: 1 / -1; padding: 20px; text-align: center;">
                <p>Tidak ada file SVG yang ditemukan.</p>
                <button class="btn btn-primary" onclick="loadGallery()">Muat Ulang</button>
            </div>`;
        return;
    }
    
    container.innerHTML = files.map(generateCardHtml).join('');
}

function renderSkeleton(count) {
    const container = el('#gallery');
    if (!container) return;
    
    const skeletonHtml = `
    <div class="card skeleton">
        <a class="thumb skeleton"></a>
        <div class="card-body">
            <div class="title"></div>
            <div class="btn-row"></div>
        </div>
    </div>`;
    
    container.innerHTML = Array.from({ length: count }, () => skeletonHtml).join('');
}

function renderPagination() {
    const container = el('#pagination');
    if (!container) return;
    
    const { page, pageSize, totalPages, totalItems } = state.paging;
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    function createButton(pageNum, label, disabled = false, active = false) {
        return `
            <button class="page-btn ${active ? 'active' : ''}" 
                    ${disabled ? 'disabled' : ''} 
                    data-page="${pageNum}" 
                    aria-label="Halaman ${label}">
                ${label}
            </button>`;
    }
    
    const buttons = [];
    buttons.push(createButton(1, '«', page === 1));
    buttons.push(createButton(Math.max(1, page - 1), '‹', page === 1));
    
    const windowSize = 2;
    let startPage = Math.max(1, page - windowSize);
    let endPage = Math.min(totalPages, page + windowSize);
    
    if (startPage > 1) {
        buttons.push(createButton(1, '1', false, page === 1));
        if (startPage > 2) buttons.push('<span class="ellipsis">…</span>');
    }
    
    for (let i = startPage; i <= endPage; i++) {
        buttons.push(createButton(i, String(i), false, i === page));
    }
    
    if (endPage < totalPages) {
        if (endPage < totalPages - 1) buttons.push('<span class="ellipsis">…</span>');
        buttons.push(createButton(totalPages, String(totalPages), false, page === totalPages));
    }
    
    buttons.push(createButton(Math.min(totalPages, page + 1), '›', page === totalPages));
    buttons.push(createButton(totalPages, '»', page === totalPages));
    
    const from = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
    const to = Math.min(totalItems, page * pageSize);
    
    container.innerHTML = `
        <div class="pages">${buttons.join('')}</div>
        <div class="info">${from}–${to} dari ${totalItems}</div>
    `;
}

function handleImagesLoad(container, callback) {
    const images = Array.from(container.querySelectorAll('img'));
    if (images.length === 0) {
        callback?.();
        return;
    }
    
    let loadedCount = 0;
    
    const onLoad = () => {
        loadedCount++;
        const progress = 92 + Math.min(8, Math.round((loadedCount / images.length) * 8));
        setProgress(progress, `Memuat gambar…`);
        
        if (loadedCount >= images.length) {
            setTimeout(() => callback?.(), 150);
        }
    };
    
    images.forEach(img => {
        if (img.complete && img.naturalWidth !== 0) {
            onLoad();
        } else {
            img.addEventListener('load', onLoad, { once: true });
            img.addEventListener('error', onLoad, { once: true });
        }
    });
}

function renderCurrentPage() {
    const { page, pageSize } = state.paging;
    renderSkeleton(pageSize);
    
    const startIndex = (page - 1) * pageSize;
    const endIndex = startIndex + pageSize;
    const pageFiles = state.files.slice(startIndex, endIndex);
    
    renderGallery(pageFiles);
    renderPagination();
    
    const gallery = el('#gallery');
    handleImagesLoad(gallery, hideLoader);
}

function goToPage(pageNumber) {
    if (!Number.isFinite(pageNumber)) return;
    
    const totalPages = state.paging.totalPages;
    const targetPage = Math.max(1, Math.min(totalPages, pageNumber));
    
    if (targetPage !== state.paging.page) {
        state.paging.page = targetPage;
        showLoader('Merender…');
        setProgress(90);
        renderCurrentPage();
        
        // Scroll ke galeri
        const gallery = el('#gallery');
        if (gallery) {
            gallery.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }
}

// ==============================
// DOWNLOAD FUNCTIONS
// ==============================
async function downloadSVG(fileId) {
    try {
        // Hit counter
        await fetchWithRetry(buildApiUrl('hit', { id: fileId }));
        
        // Direct download
        window.location.href = buildApiUrl('dl', { id: fileId });
        
        // Update download count in UI
        const badge = el(`#dl-${fileId}`);
        if (badge) {
            const current = parseInt(badge.textContent) || 0;
            badge.textContent = `${current + 1} unduhan`;
        }
    } catch (error) {
        showErrorDetail(error);
    }
}

async function downloadJPG(fileId) {
    try {
        // First get the SVG content
        const svgResponse = await fetchWithRetry(buildApiUrl('raw', { id: fileId }));
        const svgText = await svgResponse.text();
        
        // Hit counter
        await fetchWithRetry(buildApiUrl('hit', { id: fileId }));
        
        // Create an image from the SVG
        const img = new Image();
        const blob = new Blob([svgText], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        
        img.onload = function() {
            // Create a canvas with the same dimensions as the SVG
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            
            const ctx = canvas.getContext('2d');
            
            // Draw the SVG image onto the canvas
            ctx.drawImage(img, 0, 0);
            
            // Create a download link for the JPG
            const dataURL = canvas.toDataURL('image/jpeg', 0.9);
            const downloadLink = document.createElement('a');
            
            // Find the file name
            const file = state.files.find(f => f.id === fileId);
            const fileName = file ? file.name.replace('.svg', '.jpg') : 'image.jpg';
            
            downloadLink.href = dataURL;
            downloadLink.download = fileName;
            document.body.appendChild(downloadLink);
            downloadLink.click();
            document.body.removeChild(downloadLink);
            
            // Clean up
            URL.revokeObjectURL(url);
            
            // Update download count in UI
            const badge = el(`#dl-${fileId}`);
            if (badge) {
                const current = parseInt(badge.textContent) || 0;
                badge.textContent = `${current + 1} unduhan`;
            }
        };
        
        img.onerror = function() {
            showErrorDetail(new Error('Gagal memuat SVG untuk konversi JPG'));
            URL.revokeObjectURL(url);
        };
        
        img.src = url;
    } catch (error) {
        showErrorDetail(error);
    }
}

// ==============================
// INITIALIZATION
// ==============================
async function loadGallery() {
    if (!API_URL || API_URL.includes('PASTE_WEB_APP_URL_DISINI')) {
        showStatus('Silakan isi API_URL di script.js dengan URL Web App Google Apps Script Anda.', 'warning');
        return;
    }
    
    showLoader('Menghubungkan…');
    setProgress(3);
    
    try {
        const data = await fetchListWithProgress();
        setProgress(92, 'Menyiapkan tampilan…');
        
        const validFiles = validateFiles(data);
        state.files = validFiles;
        
        state.paging.totalItems = validFiles.length;
        state.paging.totalPages = Math.max(1, Math.ceil(validFiles.length / state.paging.pageSize));
        state.paging.page = 1; // Reset to first page
        
        renderCurrentPage();
        hideStatus();
    } catch (error) {
        console.error(error);
        hideLoader();
        showErrorDetail(error);
        
        const gallery = el('#gallery');
        if (gallery) {
            gallery.innerHTML = `
                <div class="card" style="grid-column: 1 / -1; padding: 20px; text-align: center;">
                    <p>Tidak bisa memuat galeri saat ini.</p>
                    <button class="btn btn-primary" onclick="loadGallery()">Coba Lagi</button>
                </div>`;
        }
    }
}

// ==============================
// EVENT LISTENERS
// ==============================
function setupEventListeners() {
    // Pagination
    document.addEventListener('click', (event) => {
        const target = event.target;
        
        if (target.matches('#pagination .page-btn[data-page]')) {
            event.preventDefault();
            const page = parseInt(target.getAttribute('data-page'), 10);
            goToPage(page);
        }
    });
    
    // Error log toggle
    const errorLogToggle = el('#error-log-toggle');
    if (errorLogToggle) {
        errorLogToggle.addEventListener('click', toggleErrorLog);
    }
}

// ==============================
// INITIALIZATION
// ==============================
document.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    loadGallery();
});