
(function () {
'use strict';

const APP_NAME = 'Prewed Studio AI';
const APP_VERSION = '1.0.0';
const BACKEND_URL = 'https://script.google.com/macros/s/AKfycbwR1xACc0YYhbmtkkHcXs1BGZ5fWPvg3AFqyu2SL0EV2TBwo-2xmlMrO0u6xwYJJQ3E/exec';
const APP_SECRET = 'b0022adb4c32629144bc56ffe315bfc401e5a5929052876e';
const apiKey = "";
const IMG_MODEL = 'gemini-2.5-flash-image-preview';
const TXT_MODEL = 'gemini-2.0-flash';
const LS_DEVICE = 'prewed_device_token_v1';
const LS_SESSION = 'prewed_session_v1';
const SESSION_RECHECK_MS = 15 * 60 * 1000;
const POOL = 3;
const MAX_ATTEMPTS = 3;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const RESIZE_MAX = 1280;
const SUPPORTED_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9'];
const SAFETY = [
    { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
];

const ERR_MSG = {
    KEY: 'Permintaan ditolak Google (foto terlalu besar atau sesi Canvas kedaluwarsa). Muat ulang halaman lalu coba lagi.',
    RATE_LIMIT: 'Batas pemakaian akun Google ini sedang penuh. Kurangi jumlah hasil, tunggu sebentar, atau ganti akun Google.',
    SERVER: 'Server AI sedang sibuk. Coba lagi beberapa saat lagi.',
    BLOCKED: 'Ditolak filter keamanan AI. Coba foto lain atau ubah pilihan.',
    NETWORK: 'Koneksi terputus atau terlalu lama. Periksa internet lalu coba lagi.',
    EMPTY: 'AI tidak mengirim hasil. Coba ulangi.'
};
const RETRYABLE = { NETWORK: 1, SERVER: 1, RATE_LIMIT: 1, EMPTY: 1 };

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
}
function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
}
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function toast(msg, type, ms) {
    const box = document.getElementById('toast-box');
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    const icon = type === 'error' ? 'fa-circle-exclamation' : type === 'success' ? 'fa-circle-check' : 'fa-circle-info';
    el.innerHTML = '<i class="fas ' + icon + '"></i><span></span>';
    el.querySelector('span').textContent = msg;
    el.addEventListener('click', function () { el.remove(); });
    box.appendChild(el);
    setTimeout(function () { el.remove(); }, ms || 4500);
}
function openModal(inner, onClose) {
    const m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = inner;
    document.body.appendChild(m);
    setTimeout(function () { m.classList.add('show'); }, 10);
    function close() { m.classList.remove('show'); setTimeout(function () { m.remove(); }, 200); if (onClose) onClose(); }
    m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-close]')) close(); });
    return { el: m, close: close };
}
function uiConfirm(msg, yesLabel) {
    return new Promise(function (res) {
        let done = false;
        const md = openModal('<div class="box"><p></p><div class="row"><button type="button" data-no>Batal</button><button type="button" class="danger" data-yes></button></div></div>', function () { if (!done) { done = true; res(false); } });
        md.el.querySelector('p').textContent = msg;
        md.el.querySelector('[data-yes]').textContent = yesLabel || 'Ya';
        md.el.querySelector('[data-no]').addEventListener('click', function () { done = true; res(false); md.close(); });
        md.el.querySelector('[data-yes]').addEventListener('click', function () { done = true; res(true); md.close(); });
    });
}
function previewImage(url) {
    openModal('<button class="close-x" type="button" data-close aria-label="Tutup"><i class="fas fa-xmark"></i></button><img alt="Pratinjau">');
    document.querySelector('.modal:last-of-type img').src = url;
}

function isIOS() {
    const ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
}
function b64ToBlob(b64, mime) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime || 'image/png' });
}
async function iosShareOrSave(blob, filename) {
    let file = null;
    try { file = new File([blob], filename, { type: blob.type || 'image/png' }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: filename }); return; }
        catch (err) { if (err && err.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    openModal('<button class="close-x" type="button" data-close aria-label="Tutup"><i class="fas fa-xmark"></i></button><div style="text-align:center"><img alt="Simpan foto"><p style="color:#fff;margin-top:.8rem;font-size:.9rem">Tekan lama gambar, lalu pilih "Simpan ke Foto".</p></div>', function () { setTimeout(function () { URL.revokeObjectURL(url); }, 1000); });
    document.querySelector('.modal:last-of-type img').src = url;
}
async function downloadItem(item, opts) {
    opts = opts || {};
    const blob = item.blob || (item.blob = b64ToBlob(item.b64, item.mime));
    if (window.__prewedRelaySimpan && window.__prewedRelaySimpan(blob, item.filename)) return;
    if (!opts.skipShare && isIOS()) { await iosShareOrSave(blob, item.filename); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = item.filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
}
async function downloadMany(items) {
    if (!items.length) return;
    if (isIOS() && navigator.canShare) {
        try {
            const files = items.map(function (it) { const b = it.blob || (it.blob = b64ToBlob(it.b64, it.mime)); return new File([b], it.filename, { type: b.type || 'image/png' }); });
            if (navigator.canShare({ files: files })) { await navigator.share({ files: files }); return; }
        } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const gap = isIOS() ? 1200 : 500;
    items.forEach(function (it, k) { setTimeout(function () { downloadItem(it, { skipShare: true }); }, k * gap); });
    toast('Mengunduh ' + items.length + ' foto...', 'success', 2500);
}
async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Teks disalin.', 'success', 2000); return; } catch (e) {}
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Teks disalin.', 'success', 2000); } catch (e) { toast('Gagal menyalin. Tekan lama teksnya untuk menyalin manual.', 'error'); }
    ta.remove();
}

function readAsDataURL(file) {
    return new Promise(function (res, rej) { const r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = rej; r.readAsDataURL(file); });
}
async function convertHeic(file) {
    const name = (file.name || '').toLowerCase();
    if (!/\.hei[cf]$/.test(name) && file.type !== 'image/heic' && file.type !== 'image/heif') return file;
    if (typeof heic2any !== 'function') throw new Error('HEIC');
    const blob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 });
    return new File([Array.isArray(blob) ? blob[0] : blob], name.replace(/\.hei[cf]$/, '.jpg'), { type: 'image/jpeg' });
}
function loadImage(src) {
    return new Promise(function (res, rej) { const img = new Image(); img.onload = function () { res(img); }; img.onerror = rej; img.src = src; });
}
async function processFile(file) {
    if (file.size > MAX_UPLOAD_BYTES) throw new Error('SIZE');
    const f = await convertHeic(file);
    const raw = await readAsDataURL(f);
    const img = await loadImage(raw);
    let w = img.naturalWidth, h = img.naturalHeight;
    const scale = Math.min(1, RESIZE_MAX / Math.max(w, h));
    w = Math.round(w * scale); h = Math.round(h * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const url = c.toDataURL('image/jpeg', 0.9);
    return { url: url, b64: url.split(',')[1], mime: 'image/jpeg', w: w, h: h };
}
function nearestRatio(w, h) {
    const r = w / h;
    let best = '1:1', diff = 99;
    SUPPORTED_RATIOS.forEach(function (s) { const p = s.split(':'); const d = Math.abs(p[0] / p[1] - r); if (d < diff) { diff = d; best = s; } });
    return best;
}

function apiError(code, detail) { const e = new Error(code + (detail ? ': ' + String(detail).slice(0, 200) : '')); e.code = code; return e; }
function timeoutSignal(ms) { return (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) ? AbortSignal.timeout(ms) : undefined; }
async function callGemini(model, parts, opts) {
    opts = opts || {};
    const body = { contents: [{ parts: parts }], safetySettings: SAFETY };
    if (opts.image) {
        body.generationConfig = { responseModalities: ['TEXT', 'IMAGE'] };
        if (opts.ratio) body.generationConfig.imageConfig = { aspectRatio: opts.ratio };
    } else {
        body.generationConfig = { temperature: 0.95 };
    }
    let res;
    try {
        res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + apiKey, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: timeoutSignal(120000)
        });
    } catch (e) { throw apiError('NETWORK', e && e.name); }
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    const em = json && json.error ? json.error.message : '';
    if (res.status === 429) throw apiError('RATE_LIMIT', em);
    if ([400, 401, 403, 404].indexOf(res.status) > -1) throw apiError('KEY', em || res.status);
    if (!res.ok) throw apiError('SERVER', em || res.status);
    const block = json && json.promptFeedback && json.promptFeedback.blockReason;
    const cand = json && json.candidates && json.candidates[0];
    const fin = cand && cand.finishReason;
    if (block || (fin && fin !== 'STOP' && fin !== 'MAX_TOKENS')) throw apiError('BLOCKED', block || fin);
    const ps = (cand && cand.content && cand.content.parts) || [];
    if (opts.image) {
        const p = ps.find(function (x) { return x.inlineData; });
        if (!p) throw apiError('EMPTY');
        return { b64: p.inlineData.data, mime: p.inlineData.mimeType || 'image/png' };
    }
    const txt = ps.map(function (x) { return x.text || ''; }).join('').trim();
    if (!txt) throw apiError('EMPTY');
    return { text: txt };
}

const CAMERAS = [
    'Canon EOS R5 with 85mm f/1.4 lens, shallow depth of field, creamy bokeh',
    'Sony A7R IV with 50mm f/1.2 lens, natural skin tones, soft background separation',
    'Nikon Z9 with 70-200mm f/2.8 lens, compressed perspective, beautiful background blur',
    'Fujifilm GFX 100S medium format, rich detail, film-like color rendering',
    'Canon 5D Mark IV with 35mm f/1.4 lens, environmental portrait framing'
];
const LIGHTS = [
    'natural golden hour light with warm glow and soft shadows',
    'soft diffused light, gentle shadows on the faces',
    'backlit with gentle sun flare and rim light on hair',
    'overcast daylight for even, flattering skin tones',
    'magic hour light with romantic amber tones',
    'dappled sunlight through leaves, natural light and shadow'
];
const REALISM = [
    'subtle film grain, natural skin texture, authentic expressions',
    'genuine candid moment, natural unposed body language',
    'real fabric texture and natural movement of hair and clothes',
    'color grading like Kodak Portra film, natural skin undertones',
    'natural eye catchlights, genuine smile lines, real-world imperfections'
];
function photoStyle() {
    return 'Shot with ' + pick(CAMERAS) + '. Lighting: ' + pick(LIGHTS) + '. Realism: ' + pick(REALISM) + '. ' +
        'Must look like a REAL professional pre-wedding photograph by an elite wedding photographer, not an AI render. Sharp focus on faces, natural colors, no oversaturation, correct human anatomy and hands. No text, no watermark, no logo.';
}

const COUPLE = { mode: 'together', together: null, man: null, woman: null };
function coupleReady() {
    return COUPLE.mode === 'together' ? !!COUPLE.together : !!(COUPLE.man && COUPLE.woman);
}
function coupleParts() {
    if (COUPLE.mode === 'together') {
        return {
            images: [COUPLE.together],
            who: 'the couple (the man and the woman) shown in the provided photo',
            lock: 'Keep BOTH people EXACTLY as in the provided photo: same faces, facial features, bone structure, eye shape, nose, skin tone, hairline, body proportions and any hijab. They must be clearly recognizable as the same two people. Use the photo(s) of the people ONLY for their identity. Do NOT copy anything else from them: no props or objects they hold (umbrella, flowers, bag, phone), no clothing or accessories (except hijab), no background, no lighting. Keep the natural hair color exactly as in the photo. Outfits, props and setting come ONLY from the instructions below.'
        };
    }
    return {
        images: [COUPLE.man, COUPLE.woman],
        who: 'the man from the FIRST image and the woman from the SECOND image, together as a couple',
        lock: 'Keep BOTH people EXACTLY as in their photos: the man exactly as in the first image and the woman exactly as in the second image. Same faces, facial features, bone structure, eye shape, nose, skin tone, hairline and any hijab. They must be clearly recognizable as the same two people. Use the photo(s) of the people ONLY for their identity. Do NOT copy anything else from them: no props or objects they hold (umbrella, flowers, bag, phone), no clothing or accessories (except hijab), no background, no lighting. Keep the natural hair color exactly as in the photo. Outfits, props and setting come ONLY from the instructions below.'
    };
}

function fmtDate(v) {
    if (!v) return '';
    const d = new Date(v + 'T00:00:00');
    if (isNaN(d.getTime())) return v;
    try { return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return v; }
}
function fmtDateShort(v) {
    if (!v) return '';
    const d = new Date(v + 'T00:00:00');
    if (isNaN(d.getTime())) return v;
    return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
}

const LOKASI = [
    { v: 'acak', label: 'Acak', icon: 'shuffle' },
    { v: 'pantai', label: 'Pantai', icon: 'umbrella-beach', p: 'a tropical beach at golden hour, white sand, gentle waves and a warm sunset sky' },
    { v: 'gunung', label: 'Gunung', icon: 'mountain-sun', p: 'a misty mountain viewpoint with layered green hills and pine trees, soft morning fog' },
    { v: 'sawah', label: 'Sawah', icon: 'seedling', p: 'lush green terraced rice fields in the Indonesian countryside with coconut trees and soft morning light' },
    { v: 'kafe', label: 'Kafe', icon: 'mug-hot', p: 'a cozy aesthetic coffee shop with warm wooden interior, plants and soft window light' },
    { v: 'studio', label: 'Studio', icon: 'camera-retro', p: 'a clean professional photo studio with a seamless warm backdrop and elegant soft lighting' },
    { v: 'jepang', label: 'Jepang', icon: 'torii-gate', p: 'a traditional street in Kyoto during cherry blossom season, wooden houses and falling pink sakura petals' },
    { v: 'korea', label: 'Korea', icon: 'leaf', p: 'a romantic avenue of golden ginkgo trees in Seoul in autumn, Korean drama aesthetic' },
    { v: 'paris', label: 'Paris', icon: 'landmark', p: 'a Parisian street with the Eiffel Tower in the background, classic cafe and cobblestones, romantic European vibe' },
    { v: 'sendiri', label: 'Foto sendiri', icon: 'map-location-dot', custom: true, p: 'the EXACT place shown in the LAST image (the client\'s own location photo). Recreate that place faithfully: same architecture, landmarks, layout, plants, colors and atmosphere. Do not copy any people from that photo. Place the couple naturally inside the scene with correct perspective, scale, matching light direction and realistic shadows, as if they were photographed there' }
];

const FEATURES = [
    {
        id: 'foto-prewedding', section: 'Foto Inti', icon: 'camera', title: 'Foto Prewedding', badge: 'Paling populer',
        subtitle: 'Upload foto kalian, pilih lokasi impian, dan lihat hasil prewedding sebelum foto sungguhan.',
        input: 'couple', ratio: '3:4', count: 4,
        groups: [
            { key: 'lokasi', label: 'Lokasi', options: LOKASI, def: 'acak' },
            { key: 'busana', label: 'Gaya busana', def: 'serasi', options: [
                { v: 'serasi', label: 'Kasual serasi', icon: 'shirt', p: 'stylish matching casual pre-wedding outfits in harmonious colors' },
                { v: 'formal', label: 'Formal elegan', icon: 'user-tie', p: 'elegant formal outfits: the man in a tailored suit, the woman in an elegant evening gown' },
                { v: 'putih', label: 'Serba putih', icon: 'dove', p: 'clean all-white outfits, the woman in a flowing white dress and the man in a white shirt and light trousers' },
                { v: 'muslim', label: 'Busana muslim', icon: 'mosque', p: 'elegant modest muslim outfits: the woman wears a graceful long dress with a neat hijab, the man wears a koko shirt or modest suit' }
            ] }
        ],
        fields: [{ key: 'tema', label: 'Tema tambahan', type: 'textarea', optional: true, placeholder: 'Contoh: bawa balon merah muda, suasana hujan gerimis' }],
        build: function (c) {
            return 'Create a professional PRE-WEDDING photograph of ' + c.who + '.\n' + c.lock + '\n' +
                'LOCATION: ' + c.sel.lokasi.p + '.\nOUTFIT: ' + c.sel.busana.p + '.\n' +
                (c.f.tema ? 'EXTRA THEME FROM THE CLIENT: ' + c.f.tema + '.\n' : '') +
                'POSE: a natural romantic pre-wedding pose, variation #' + (c.i + 1) + ', different from a stiff passport pose; show genuine connection between them.\n' + photoStyle();
        },
        tips: ['Foto wajah yang jelas, terang, dan menghadap kamera memberi hasil paling mirip.', 'Pilih "Acak" lalu generate 4 foto untuk melihat banyak lokasi sekaligus.', 'Kalau wajah kurang mirip, coba mode "2 foto terpisah" dengan foto close-up masing-masing.']
    },
    {
        id: 'prewed-adat', section: 'Foto Inti', icon: 'crown', title: 'Prewedding Adat', badge: 'Adat Nusantara',
        subtitle: 'Foto berdua memakai busana adat lengkap dengan latar khas daerahnya.',
        input: 'couple', ratio: '3:4', count: 4,
        groups: [
            { key: 'adat', label: 'Adat', def: 'jawa', options: [
                { v: 'jawa', label: 'Jawa', icon: 'crown', p: 'Javanese traditional bridal attire: the woman wears a black velvet kebaya with gold embroidery, batik jarik and a Javanese sanggul with jasmine strands (ronce melati); the man wears a beskap, batik jarik and blangkon. Background: a Javanese joglo pendopo with carved teak wood' },
                { v: 'sunda', label: 'Sunda', icon: 'crown', p: 'Sundanese traditional bridal attire: the woman wears a white kebaya with a golden siger Sunda crown, the man wears a white beskap with a Sundanese headpiece. Background: a traditional Sundanese house with bamboo details and rice fields' },
                { v: 'minang', label: 'Minang', icon: 'crown', p: 'Minangkabau traditional bridal attire: the woman wears a large layered golden suntiang headdress with a red and gold baju kurung, the man wears red and gold baju gadang with a deta headpiece. Background: a Rumah Gadang with curved gonjong roofs' },
                { v: 'bali', label: 'Bali', icon: 'crown', p: 'Balinese traditional bridal attire payas agung: the woman wears a golden frangipani crown and songket, the man wears an udeng headband and songket. Background: a Balinese temple gate (candi bentar) with frangipani trees' },
                { v: 'bugis', label: 'Bugis', icon: 'crown', p: 'Bugis-Makassar traditional bridal attire: the woman wears a bright baju bodo with gold jewelry and a Bugis headdress, the man wears jas tutup with a silk sarong and songkok. Background: a traditional Bugis stilt house' },
                { v: 'betawi', label: 'Betawi', icon: 'crown', p: 'Betawi traditional bridal attire: the woman wears a red and gold Betawi bridal dress with a siangko veil and kembang goyang ornaments, the man wears the dandanan care haji robe with a headpiece. Background: a Betawi house with gigi balang ornaments' }
            ] },
            { key: 'hijab', label: 'Pengantin wanita', def: 'ikut', options: [
                { v: 'ikut', label: 'Ikuti foto', icon: 'image', p: '' },
                { v: 'hijab', label: 'Berhijab', icon: 'user', p: 'The woman wears a hijab styled elegantly to match the traditional attire, keeping the traditional headpiece on top of the hijab.' }
            ] }
        ],
        build: function (c) {
            return 'Create a professional traditional Indonesian PRE-WEDDING photograph of ' + c.who + '.\n' + c.lock + '\n' +
                'ATTIRE AND SETTING: ' + c.sel.adat.p + '. The costume must be culturally accurate and complete.\n' +
                (c.sel.hijab.p ? c.sel.hijab.p + '\n' : '') +
                'POSE: graceful, dignified and romantic, variation #' + (c.i + 1) + '.\n' + photoStyle();
        },
        tips: ['Untuk pengantin berhijab, pilih "Berhijab" supaya mahkota adat dipasang di atas hijab.', 'Rasio 3:4 paling pas untuk cetak foto pajangan.', 'Generate beberapa kali: tiap hasil memberi pose dan angle berbeda.']
    },
    {
        id: 'pose-pasangan', section: 'Foto Inti', icon: 'people-arrows', title: 'Pose Pasangan', badge: '1 pose = 1 foto',
        subtitle: 'Pilih pose romantis atau kocak. Setiap pose yang dipilih menjadi satu foto.',
        input: 'couple', ratio: '3:4', countFrom: 'pose', maxPick: 8,
        groups: [
            { key: 'pose', label: 'Pose (pilih beberapa)', multi: true, def: ['peluk-belakang', 'gendong'], options: [
                { v: 'peluk-belakang', label: 'Peluk dari belakang', icon: 'heart', p: 'the man hugs the woman from behind, both smiling softly' },
                { v: 'dahi', label: 'Dahi bersentuhan', icon: 'heart', p: 'foreheads touching with eyes closed, intimate and tender' },
                { v: 'gandeng', label: 'Gandengan jalan', icon: 'heart', p: 'walking hand in hand toward the camera, laughing naturally' },
                { v: 'tatap', label: 'Saling menatap', icon: 'heart', p: 'looking into each other\'s eyes up close with gentle smiles' },
                { v: 'kening', label: 'Cium kening', icon: 'heart', p: 'the man gently kisses the woman\'s forehead while she smiles with closed eyes' },
                { v: 'dansa', label: 'Berdansa', icon: 'music', p: 'slow dancing together, the man twirling the woman, her dress flowing' },
                { v: 'lamar', label: 'Melamar', icon: 'ring', p: 'the man kneels on one knee offering a ring, the woman covers her mouth in happy surprise' },
                { v: 'gendong', label: 'Digendong (kocak)', icon: 'face-laugh-beam', p: 'playful piggyback ride, the woman on the man\'s back, both laughing out loud' },
                { v: 'kejar', label: 'Kejar-kejaran (kocak)', icon: 'face-laugh-beam', p: 'playfully chasing each other, candid motion, big laughs' },
                { v: 'cubit', label: 'Cubit pipi (kocak)', icon: 'face-laugh-squint', p: 'the woman pinches the man\'s cheeks while he makes a funny face' },
                { v: 'superhero', label: 'Pose superhero (kocak)', icon: 'bolt', p: 'both strike an exaggerated superhero pose side by side, funny confident faces' },
                { v: 'lompat', label: 'Lompat bareng (kocak)', icon: 'person-running', p: 'jumping together mid-air holding hands, joyful expressions, frozen motion' }
            ] },
            { key: 'lokasi', label: 'Lokasi', options: LOKASI, def: 'acak' }
        ],
        build: function (c) {
            return 'Create a professional PRE-WEDDING photograph of ' + c.who + '.\n' + c.lock + '\n' +
                'POSE (follow exactly): ' + c.sel.pose.p + '. Full or three-quarter body so the pose is clearly visible.\n' +
                'LOCATION: ' + c.sel.lokasi.p + '.\nOUTFIT: stylish matching pre-wedding outfits.\n' + photoStyle();
        },
        label: function (c) { return c.sel.pose.label; },
        tips: ['Campur pose romantis dan kocak supaya album prewedding lebih hidup.', 'Maksimal 8 pose per sekali generate.', 'Pose kocak paling bagus di lokasi terbuka seperti pantai atau sawah.']
    },
    {
        id: 'photobooth', section: 'Foto Inti', icon: 'film', title: 'Couple Photobooth', badge: 'Strip foto',
        subtitle: 'Cetakan photobooth berisi beberapa frame ekspresi kalian dalam satu gambar.',
        input: 'couple', ratio: '9:16', count: 2,
        groups: [
            { key: 'layout', label: 'Tata letak', def: 'strip', options: [
                { v: 'strip', label: 'Strip 4 foto', icon: 'grip-lines', p: 'a vertical photobooth strip with 4 frames stacked from top to bottom' },
                { v: 'grid', label: 'Grid 2x2', icon: 'table-cells-large', p: 'a 2 by 2 grid of 4 photobooth frames on one print' },
                { v: 'tiga', label: 'Strip 3 foto', icon: 'grip', p: 'a vertical photobooth strip with 3 frames' },
                { v: 'polaroid', label: 'Polaroid', icon: 'image', p: 'a single large instant polaroid photo with a thick white bottom border' }
            ] },
            { key: 'gaya', label: 'Gaya', def: 'korea', options: [
                { v: 'korea', label: 'Ala Korea', icon: 'star', p: 'Korean self photo studio style, soft pastel background, cute hand-drawn doodles and stickers around the frames' },
                { v: 'bw', label: 'Hitam putih klasik', icon: 'circle-half-stroke', p: 'classic black and white analog photobooth, high contrast, timeless' },
                { v: 'vintage', label: 'Film vintage', icon: 'film', p: 'vintage film photobooth with warm faded colors, light leaks and grain' },
                { v: 'pastel', label: 'Pastel manis', icon: 'heart', p: 'sweet pastel pink and cream colors with small hearts' }
            ] }
        ],
        fields: [{ key: 'tulisan', label: 'Tulisan di bawah strip', optional: true, placeholder: 'Contoh: Raka & Nisa 2027' }],
        build: function (c) {
            return 'Create a photobooth print featuring ' + c.who + '.\n' + c.lock + '\n' +
                'LAYOUT: ' + c.sel.layout.p + '. Each frame shows them with a DIFFERENT playful expression or pose: big smiles, kiss on the cheek, funny faces, hugging, heart hands with fingers.\n' +
                'STYLE: ' + c.sel.gaya.p + '.\n' +
                (c.f.tulisan ? 'Print the text "' + c.f.tulisan + '" with EXACT correct spelling in small neat lettering at the bottom margin of the print.\n' : 'No text on the print.\n') +
                'Show the whole print neatly centered, as a real photobooth print photographed flat. Faces must stay recognizable in every frame.';
        },
        tips: ['Rasio 9:16 paling pas untuk strip, rasio 1:1 untuk grid.', 'Tulisan pendek (nama dan tahun) lebih rapi dibanding kalimat panjang.', 'Cocok untuk story Instagram atau hiasan meja tamu.']
    },
    {
        id: 'coba-outfit', section: 'Gaya', icon: 'shirt', title: 'Coba Outfit', badge: 'Fitting virtual',
        subtitle: 'Lihat kalian memakai kebaya, beskap, jas, gaun, atau busana pengantin muslim sebelum menyewa.',
        input: 'couple', ratio: '3:4', count: 2,
        groups: [
            { key: 'wanita', label: 'Busana wanita', def: 'kebaya-modern', options: [
                { v: 'kebaya-modern', label: 'Kebaya modern', icon: 'person-dress', p: 'a modern white brocade kebaya with a long trailing skirt' },
                { v: 'kebaya-jawa', label: 'Kebaya klasik', icon: 'person-dress', p: 'a classic black velvet Javanese kebaya with gold embroidery and batik jarik' },
                { v: 'ballgown', label: 'Gaun ballgown', icon: 'person-dress', p: 'a white princess ballgown wedding dress with lace and a long veil' },
                { v: 'mermaid', label: 'Gaun mermaid', icon: 'person-dress', p: 'an elegant fitted mermaid wedding gown in ivory satin' },
                { v: 'pastel', label: 'Gaun pastel', icon: 'person-dress', p: 'a flowing pastel tulle gown in dusty pink' },
                { v: 'syari', label: 'Pengantin syar\'i', icon: 'person-dress', p: 'a modest white syar\'i bridal gamis with a long flowing hijab and a delicate crown' }
            ] },
            { key: 'pria', label: 'Busana pria', def: 'jas-hitam', options: [
                { v: 'jas-hitam', label: 'Jas hitam', icon: 'user-tie', p: 'a classic black tuxedo with a bow tie' },
                { v: 'jas-putih', label: 'Jas putih', icon: 'user-tie', p: 'a white wedding suit with a white shirt' },
                { v: 'beskap', label: 'Beskap', icon: 'user-tie', p: 'a Javanese beskap with batik jarik and blangkon' },
                { v: 'batik', label: 'Kemeja batik', icon: 'user-tie', p: 'a premium long-sleeve batik shirt with dark trousers' },
                { v: 'koko', label: 'Koko putih', icon: 'user-tie', p: 'a white koko shirt with a black peci and white trousers' },
                { v: 'navy', label: 'Jas navy', icon: 'user-tie', p: 'a slim navy blue suit with a light tie' }
            ] },
            { key: 'latar', label: 'Latar', def: 'studio', options: [
                { v: 'studio', label: 'Studio polos', icon: 'square', p: 'a clean light studio backdrop like a bridal boutique fitting photo' },
                { v: 'pelaminan', label: 'Pelaminan', icon: 'couch', p: 'an elegant wedding stage (pelaminan) with flowers' },
                { v: 'taman', label: 'Taman', icon: 'tree', p: 'a beautiful garden with soft greenery' }
            ] }
        ],
        build: function (c) {
            return 'Create a full-body fashion fitting photograph of ' + c.who + '.\n' + c.lock + '\n' +
                'Dress the WOMAN in ' + c.sel.wanita.p + '. Dress the MAN in ' + c.sel.pria.p + '. The outfits must fit their bodies naturally with realistic fabric, folds and texture.\n' +
                'SETTING: ' + c.sel.latar.p + '. Standing side by side, full body visible from head to shoes, variation #' + (c.i + 1) + '.\n' + photoStyle();
        },
        tips: ['Pakai latar "Studio polos" supaya detail busana paling jelas.', 'Bandingkan beberapa kombinasi sebelum memesan ke butik atau rental.', 'Foto seluruh badan memberi hasil proporsi tubuh yang lebih akurat.']
    },
    {
        id: 'riasan-rambut', section: 'Gaya', icon: 'wand-magic-sparkles', title: 'Coba Riasan & Rambut', badge: 'Untuk pengantin wanita',
        subtitle: 'Lihat dulu tampilan riasan dan tatanan rambut atau hijab sebelum hari H.',
        input: 'single', inputLabel: 'Foto wajah calon pengantin wanita', ratio: '3:4', count: 2,
        groups: [
            { key: 'riasan', label: 'Riasan', def: 'flawless', options: [
                { v: 'flawless', label: 'Natural flawless', icon: 'star', p: 'natural flawless bridal makeup, soft glowing skin, nude-pink lips, soft brown eyeshadow' },
                { v: 'glam', label: 'Bold glam', icon: 'star', p: 'bold glamorous bridal makeup, defined eyeliner, false lashes, contour and rich red lips' },
                { v: 'korea', label: 'Korea dewy', icon: 'droplet', p: 'Korean-style dewy glass-skin bridal makeup, straight brows, gradient coral lips' },
                { v: 'paes', label: 'Paes ageng Jawa', icon: 'crown', p: 'traditional Javanese paes ageng bridal makeup with black paes forehead pattern and gold accents' },
                { v: 'sunda', label: 'Riasan Sunda siger', icon: 'crown', p: 'traditional Sundanese bridal makeup with a golden siger crown' }
            ] },
            { key: 'rambut', label: 'Rambut / hijab', def: 'sanggul-modern', options: [
                { v: 'sanggul-modern', label: 'Sanggul modern', icon: 'spa', p: 'a modern low bun with soft face-framing strands and small pearl pins' },
                { v: 'sanggul-jawa', label: 'Sanggul klasik', icon: 'spa', p: 'a classic Javanese sanggul decorated with jasmine strands' },
                { v: 'gelombang', label: 'Gelombang terurai', icon: 'wind', p: 'long loose romantic waves with a delicate hair vine' },
                { v: 'kepang', label: 'Kepang samping', icon: 'wind', p: 'a soft side braid with small white flowers' },
                { v: 'hijab-modern', label: 'Hijab pengantin modern', icon: 'user', p: 'a modern bridal hijab style with layered draping and a small crown' },
                { v: 'hijab-syari', label: 'Hijab syar\'i', icon: 'user', p: 'a long syar\'i bridal hijab covering the chest, neat and elegant, with a delicate headpiece' }
            ] }
        ],
        build: function (c) {
            return 'Create a close-up bridal beauty portrait of the woman in the provided photo.\n' +
                'Keep her EXACTLY the same person: same face shape, facial features, eye shape, nose, lips shape and skin tone. Only change makeup and hair styling.\n' +
                'MAKEUP: ' + c.sel.riasan.p + '.\nHAIR: ' + c.sel.rambut.p + '.\n' +
                'Head and shoulders framing, soft beauty lighting, clean elegant background, variation #' + (c.i + 1) + '. Photorealistic, natural skin texture, no text.';
        },
        tips: ['Pakai foto wajah tanpa makeup tebal dan tanpa filter supaya hasilnya akurat.', 'Simpan hasil favorit lalu tunjukkan ke MUA sebagai referensi.', 'Wajah menghadap depan dengan cahaya merata memberi hasil terbaik.']
    },
    {
        id: 'save-the-date', section: 'Undangan', icon: 'calendar-days', title: 'Save the Date', badge: 'Poster undangan',
        subtitle: 'Poster save the date berisi foto kalian, nama, tanggal, dan lokasi acara.',
        input: 'couple', ratio: '9:16', count: 2,
        fields: [
            { key: 'pria', label: 'Nama panggilan pria', placeholder: 'Raka' },
            { key: 'wanita', label: 'Nama panggilan wanita', placeholder: 'Nisa' },
            { key: 'tanggal', label: 'Tanggal acara', type: 'date' },
            { key: 'lokasi', label: 'Kota / tempat', optional: true, placeholder: 'Bandung' }
        ],
        groups: [
            { key: 'gaya', label: 'Gaya poster', def: 'emas', options: [
                { v: 'emas', label: 'Elegan emas', icon: 'gem', p: 'luxury elegant style with gold foil lettering, ivory background and thin gold lines' },
                { v: 'floral', label: 'Floral cat air', icon: 'fan', p: 'soft watercolor floral style with blush roses and greenery around the photo' },
                { v: 'minimalis', label: 'Minimalis modern', icon: 'minus', p: 'clean minimalist modern layout, lots of white space, modern serif typography' },
                { v: 'rustic', label: 'Rustic', icon: 'tree', p: 'rustic style with kraft paper texture, dried flowers and handwritten script' },
                { v: 'islami', label: 'Islami', icon: 'mosque', p: 'elegant Islamic style with subtle geometric arabesque ornaments in gold and emerald' },
                { v: 'film', label: 'Film vintage', icon: 'film', p: 'vintage film editorial style with grain, cinematic photo and retro typography' }
            ] }
        ],
        require: ['pria', 'wanita', 'tanggal'],
        build: function (c) {
            const lines = ['SAVE THE DATE', c.f.pria + ' & ' + c.f.wanita, fmtDateShort(c.f.tanggal)];
            if (c.f.lokasi) lines.push(c.f.lokasi);
            return 'Design a wedding SAVE THE DATE poster featuring a romantic photo of ' + c.who + '.\n' + c.lock + '\n' +
                'DESIGN STYLE: ' + c.sel.gaya.p + '.\n' +
                'TYPOGRAPHY: render ONLY these text lines, each with EXACT correct spelling, beautiful readable typography, no other words:\n' +
                lines.map(function (l) { return '- "' + l + '"'; }).join('\n') + '\n' +
                'The photo is the main focus, text placed so it never covers the faces. Professional print-ready invitation design, layout variation #' + (c.i + 1) + '.';
        },
        tips: ['Nama pendek (panggilan) membuat tulisan lebih rapi dan jarang salah eja.', 'Periksa ejaan dan tanggal di hasil sebelum dibagikan.', 'Rasio 9:16 pas untuk story dan status WhatsApp.']
    },
    {
        id: 'karikatur', section: 'Undangan', icon: 'face-smile', title: 'Karikatur Pasangan', badge: 'Undangan & souvenir',
        subtitle: 'Ubah foto kalian menjadi karikatur atau ilustrasi lucu untuk undangan, souvenir, atau logo inisial.',
        input: 'couple', ratio: '1:1', count: 2,
        groups: [
            { key: 'gaya', label: 'Gaya gambar', def: 'kepala-besar', options: [
                { v: 'kepala-besar', label: 'Karikatur kepala besar', icon: 'face-grin-wide', p: 'a classic caricature with big heads and small bodies, exaggerated but flattering features, clean digital painting' },
                { v: 'chibi', label: 'Chibi lucu', icon: 'face-smile-beam', p: 'a cute chibi illustration with big sparkly eyes and tiny bodies' },
                { v: '3d', label: 'Animasi 3D', icon: 'cube', p: 'a cute 3D animated movie character style with soft lighting and smooth textures' },
                { v: 'pensil', label: 'Sketsa pensil', icon: 'pencil', p: 'an elegant hand-drawn pencil sketch with fine shading' },
                { v: 'catair', label: 'Cat air', icon: 'palette', p: 'a soft watercolor illustration with gentle washes of color' },
                { v: 'garis', label: 'Line art minimalis', icon: 'signature', p: 'minimalist continuous line art on a plain background, suitable for a wedding logo' }
            ] },
            { key: 'baju', label: 'Pakaian', def: 'pengantin', options: [
                { v: 'pengantin', label: 'Baju pengantin', icon: 'ring', p: 'wearing wedding attire (bride and groom)' },
                { v: 'ikut', label: 'Ikuti foto', icon: 'image', p: 'wearing the same clothes as in the photo' },
                { v: 'adat', label: 'Adat Jawa', icon: 'crown', p: 'wearing Javanese traditional wedding attire' }
            ] }
        ],
        build: function (c) {
            return 'Turn ' + c.who + ' into ' + c.sel.gaya.p + ', ' + c.sel.baju.p + '.\n' +
                'They must still be clearly recognizable: keep their face shapes, hairstyles, any hijab, glasses and distinctive features.\n' +
                'Cute romantic pose together, plain soft background, centered composition suitable for printing on invitations and souvenirs, variation #' + (c.i + 1) + '. No text.';
        },
        tips: ['Gaya "Line art minimalis" cocok untuk logo inisial di undangan.', 'Rasio 1:1 paling fleksibel untuk stiker souvenir dan gantungan kunci.', 'Pilih "Ikuti foto" kalau ingin pakaian sama dengan foto asli.']
    },
    {
        id: 'stiker-wa', section: 'Undangan', icon: 'note-sticky', title: 'Stiker WA Pasangan', badge: '1 ekspresi = 1 stiker',
        subtitle: 'Stiker WhatsApp pasangan dengan tulisan lucu. Pilih ekspresinya, setiap pilihan jadi satu stiker.',
        input: 'couple', ratio: '1:1', countFrom: 'ekspresi', maxPick: 10,
        groups: [
            { key: 'ekspresi', label: 'Ekspresi (pilih beberapa)', multi: true, def: ['sayang', 'siap-halal', 'kangen'], options: [
                { v: 'sayang', label: 'Sayang kamu', icon: 'heart', text: 'Sayang kamu', p: 'hugging each other lovingly with heart eyes' },
                { v: 'kangen', label: 'Kangen', icon: 'face-sad-tear', text: 'Kangen...', p: 'pouting and missing each other, cute sad faces' },
                { v: 'siap-halal', label: 'Siap halal!', icon: 'ring', text: 'Siap halal!', p: 'excited fist pump together, wearing wedding attire' },
                { v: 'malu', label: 'Malu-malu', icon: 'face-flushed', text: 'Malu ih', p: 'shy blushing faces covering their cheeks' },
                { v: 'peluk', label: 'Peluk dulu', icon: 'hands-holding', text: 'Peluk dulu', p: 'big warm hug with eyes closed' },
                { v: 'ngambek', label: 'Ngambek', icon: 'face-angry', text: 'Ngambek!', p: 'the woman sulks with crossed arms while the man tries to cheer her up' },
                { v: 'otw', label: 'OTW nikah', icon: 'car', text: 'OTW nikah', p: 'happily running together holding a sign, excited' },
                { v: 'makasih', label: 'Makasih', icon: 'hands-praying', text: 'Makasih ya', p: 'bowing politely together with grateful smiles' },
                { v: 'semangat', label: 'Semangat', icon: 'fire', text: 'Semangat!', p: 'cheering with both fists up, energetic' },
                { v: 'hehe', label: 'Hehe', icon: 'face-grin-squint', text: 'Hehe', p: 'cheeky grins and peace signs' }
            ] },
            { key: 'gaya', label: 'Gaya stiker', def: 'foto', options: [
                { v: 'foto', label: 'Foto asli', icon: 'image', p: 'photorealistic cut-out of the real couple' },
                { v: 'kartun', label: 'Kartun lucu', icon: 'face-smile-beam', p: 'cute cartoon illustration of the couple' }
            ] }
        ],
        build: function (c) {
            return 'Create a WhatsApp sticker of ' + c.who + '.\n' + c.lock + '\n' +
                'STYLE: ' + c.sel.gaya.p + ', die-cut sticker with a thick white outline around them, on a plain flat light background.\n' +
                'EXPRESSION AND POSE: ' + c.sel.ekspresi.p + '.\n' +
                'Add the text "' + c.sel.ekspresi.text + '" with EXACT correct spelling in bold playful sticker lettering near the bottom. No other text.';
        },
        label: function (c) { return c.sel.ekspresi.label; },
        tips: ['Unduh hasilnya lalu jadikan stiker lewat aplikasi pembuat stiker WhatsApp.', 'Gaya "Kartun lucu" biasanya lebih rapi untuk ukuran stiker kecil.', 'Maksimal 10 ekspresi per sekali generate.']
    },
    {
        id: 'kata-undangan', section: 'Undangan', icon: 'feather-pointed', title: 'Kata-kata Undangan', badge: 'Teks siap pakai',
        subtitle: 'Buat kata-kata undangan, caption save the date, dan ucapan terima kasih dalam beberapa versi.',
        input: 'none', kind: 'text', count: 3, maxCount: 5,
        fields: [
            { key: 'pria', label: 'Nama pria', placeholder: 'Raka Pratama' },
            { key: 'wanita', label: 'Nama wanita', placeholder: 'Nisa Amalia' },
            { key: 'tanggal', label: 'Tanggal acara', type: 'date', optional: true },
            { key: 'tempat', label: 'Tempat acara', optional: true, placeholder: 'Gedung Serbaguna, Bandung' },
            { key: 'catatan', label: 'Catatan tambahan', type: 'textarea', optional: true, placeholder: 'Contoh: nama orang tua, kisah singkat kami bertemu di kampus' }
        ],
        groups: [
            { key: 'jenis', label: 'Jenis teks', def: 'undangan-resmi', options: [
                { v: 'undangan-resmi', label: 'Undangan resmi', icon: 'envelope', p: 'a formal wedding invitation text (opening greeting, invitation to attend, event details, closing)' },
                { v: 'undangan-santai', label: 'Undangan santai', icon: 'envelope-open', p: 'a warm casual digital wedding invitation message for friends, suitable to send via WhatsApp' },
                { v: 'caption', label: 'Caption save the date', icon: 'hashtag', p: 'an Instagram caption for a save the date or pre-wedding post, with a few relevant hashtags' },
                { v: 'terima-kasih', label: 'Ucapan terima kasih', icon: 'hands-praying', p: 'a thank-you message for guests after the wedding' },
                { v: 'quote', label: 'Quote romantis', icon: 'quote-left', p: 'a short romantic quote to print on the invitation or souvenir' }
            ] },
            { key: 'nada', label: 'Nada', def: 'hangat', options: [
                { v: 'hangat', label: 'Hangat', icon: 'sun', p: 'warm and heartfelt' },
                { v: 'islami', label: 'Islami', icon: 'mosque', p: 'Islamic, may include a suitable Quran verse reference (for example Ar-Rum 21) and polite Islamic greetings' },
                { v: 'formal', label: 'Formal', icon: 'user-tie', p: 'formal and polite' },
                { v: 'lucu', label: 'Lucu', icon: 'face-laugh', p: 'light, playful and funny but still respectful' }
            ] },
            { key: 'bahasa', label: 'Bahasa', def: 'id', options: [
                { v: 'id', label: 'Indonesia', icon: 'language', p: 'Indonesian (Bahasa Indonesia)' },
                { v: 'en', label: 'Inggris', icon: 'language', p: 'English' },
                { v: 'jawa', label: 'Jawa krama', icon: 'language', p: 'polite Javanese (krama inggil)' },
                { v: 'sunda', label: 'Sunda halus', icon: 'language', p: 'polite Sundanese (basa lemes)' }
            ] }
        ],
        require: ['pria', 'wanita'],
        build: function (c) {
            const info = ['Groom: ' + c.f.pria, 'Bride: ' + c.f.wanita];
            if (c.f.tanggal) info.push('Date: ' + fmtDate(c.f.tanggal));
            if (c.f.tempat) info.push('Venue: ' + c.f.tempat);
            if (c.f.catatan) info.push('Notes: ' + c.f.catatan);
            return 'You are an expert Indonesian wedding copywriter. Write ' + c.n + ' DIFFERENT versions of ' + c.sel.jenis.p + '.\n' +
                'Tone: ' + c.sel.nada.p + '. Language: ' + c.sel.bahasa.p + '.\n' + info.join('\n') + '\n' +
                'Use only the details given, never invent names, dates or places. If a detail is missing, leave a placeholder like [tanggal].\n' +
                'Output ONLY the versions, separated by a line containing exactly ===. No titles, no numbering, no markdown symbols like ** or #.';
        },
        tips: ['Isi catatan tambahan (nama orang tua, kisah kalian) supaya teksnya terasa personal.', 'Pilih nada "Islami" untuk undangan dengan salam dan kutipan ayat.', 'Tekan tombol salin di tiap versi lalu tempel ke undangan digital atau WhatsApp.']
    },
    {
        id: 'perjelas-foto', section: 'Utilitas', icon: 'wand-sparkles', title: 'Perjelas Foto', badge: 'Foto buram jadi tajam',
        subtitle: 'Pertajam foto yang buram atau pecah, misalnya foto lama atau hasil tangkapan layar.',
        input: 'single', inputLabel: 'Foto yang ingin diperjelas', ratioAuto: true, count: 1, maxCount: 2,
        build: function () {
            return 'Restore and enhance this photo: increase sharpness and clarity, remove blur, noise and compression artifacts, recover fine natural details in faces, hair and fabric. ' +
                'Keep EXACTLY the same composition, people, faces, expressions, clothes, colors and background. Do not add, remove or restyle anything. Photorealistic result, natural skin texture.';
        },
        tips: ['Hasil paling bagus untuk foto yang buram ringan sampai sedang.', 'Wajah yang sangat kecil di foto grup bisa berubah sedikit, jadi periksa hasilnya.', 'Gunakan sebelum foto dicetak besar atau dijadikan poster.']
    },
    {
        id: 'perluas-foto', section: 'Utilitas', icon: 'expand', title: 'Perluas Foto', badge: 'Ubah ukuran tanpa terpotong',
        subtitle: 'Lebarkan latar foto ke rasio baru, misalnya foto potret menjadi lanskap untuk banner pernikahan.',
        input: 'single', inputLabel: 'Foto yang ingin diperluas', ratio: '16:9', count: 1, maxCount: 2,
        ratios: ['16:9', '9:16', '4:3', '3:4', '1:1', '4:5'],
        build: function (c) {
            return 'Extend (outpaint) this photo to fill a ' + c.ratio + ' frame. Keep the original photo content exactly unchanged in the center: same people, faces, clothes and details. ' +
                'Naturally continue the background, scenery, lighting and perspective into the new areas so it looks like one seamless original photograph. No borders, no text.';
        },
        tips: ['Pilih rasio 16:9 untuk banner atau layar di gedung acara.', 'Latar sederhana (langit, tembok, alam) diperluas paling mulus.', 'Generate 2 kali lalu pilih sambungan latar yang paling natural.']
    },
    {
        id: 'ganti-background', section: 'Utilitas', icon: 'fill-drip', title: 'Ganti Background Polos', badge: 'Latar bersih',
        subtitle: 'Ganti latar foto menjadi warna polos untuk undangan, pas foto, atau bahan desain.',
        input: 'single', inputLabel: 'Foto yang ingin diganti latarnya', ratioAuto: true, count: 1, maxCount: 2,
        groups: [
            { key: 'warna', label: 'Warna latar', def: 'putih', options: [
                { v: 'putih', label: 'Putih', icon: 'square', p: 'pure solid white (#FFFFFF)' },
                { v: 'abu', label: 'Abu studio', icon: 'square', p: 'soft neutral grey studio backdrop with a subtle gradient' },
                { v: 'krem', label: 'Krem', icon: 'square', p: 'warm cream beige solid color' },
                { v: 'pink', label: 'Pink pastel', icon: 'square', p: 'soft pastel pink solid color' },
                { v: 'hijau', label: 'Hijau chroma', icon: 'square', p: 'flat chroma key green (#00B140) for easy editing' },
                { v: 'hitam', label: 'Hitam', icon: 'square', p: 'solid deep black' }
            ] }
        ],
        build: function (c) {
            return 'Replace ONLY the background of this photo with ' + c.sel.warna.p + '. ' +
                'Keep the people exactly the same: faces, hair, any hijab, clothes, pose, edges and lighting on them. Clean precise edges around hair and clothes, no halo. No text.';
        },
        tips: ['Pilih hijau chroma kalau fotonya mau diedit lagi di aplikasi desain.', 'Foto dengan subjek terlihat jelas dari latar memberi tepi paling rapi.', 'Latar putih cocok untuk bahan undangan cetak.']
    }
];

let currentTab = null;
const hosts = {};

function createFeatureTab(cfg) {
    const S = {
        sel: {}, fields: {}, ratio: cfg.ratio || '3:4', count: cfg.count || 1,
        single: null, results: [], jobs: [], busy: false
    };
    (cfg.groups || []).forEach(function (g) {
        S.sel[g.key] = g.multi ? new Set(g.def || []) : (g.def || g.options[0].v);
    });
    const isText = cfg.kind === 'text';
    const maxCount = cfg.maxCount || 6;
    let step = 0;
    function stepHead(title, opt) {
        step++;
        return '<h3 class="step-title"><span class="step-num">' + step + '</span><span>' + title + (opt ? ' <span class="opt">(opsional)</span>' : '') + '</span></h3>';
    }

    let html = '<section id="panel-' + cfg.id + '" class="panel hidden" data-panel="' + cfg.id + '">' +
        '<header class="panel-head"><div class="badge"><i class="fas fa-' + cfg.icon + '"></i>' + esc(cfg.badge || '') + '</div>' +
        '<h1 class="brand-font">' + esc(cfg.title) + '</h1><p>' + esc(cfg.subtitle) + '</p></header>' +
        '<div class="panel-grid"><div class="col-in">';

    if (cfg.input === 'couple') {
        html += '<div class="card">' + stepHead('Foto kalian berdua') + '<div data-couple-host></div><p class="hint">Cukup upload sekali, foto ini dipakai di semua menu.</p></div>';
    } else if (cfg.input === 'single') {
        html += '<div class="card">' + stepHead(cfg.inputLabel || 'Upload foto') +
            '<label class="upbox" data-single><input type="file" accept="image/*,.heic,.heif" hidden>' +
            '<div class="ph"><i class="fas fa-cloud-arrow-up"></i><div class="t1">Klik untuk upload foto</div><div class="t2">JPG, PNG, HEIC &middot; maks 20 MB</div></div><img alt="Foto"></label>' +
            '<button type="button" class="up-remove hidden" data-single-remove><i class="fas fa-trash"></i> Hapus foto</button></div>';
    }
    const fieldsAllOpt = !!(cfg.fields && cfg.fields.every(function (f) { return f.optional; }));
    function fieldsCard() {
        if (!cfg.fields || !cfg.fields.length) return;
        html += '<div class="card">' + stepHead(isText || cfg.require ? 'Isi data' : 'Detail tambahan', fieldsAllOpt) +
            cfg.fields.map(function (f) {
                const ph = f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '';
                const input = f.type === 'textarea' ? '<textarea data-field="' + f.key + '"' + ph + '></textarea>' :
                    '<input type="' + (f.type || 'text') + '" data-field="' + f.key + '"' + ph + '>';
                return '<label class="field"><span>' + esc(f.label) + (f.optional ? ' (opsional)' : '') + '</span>' + input + '</label>';
            }).join('') + '</div>';
    }
    if (!fieldsAllOpt) fieldsCard();
    if (cfg.groups && cfg.groups.length) {
        html += '<div class="card">' + stepHead('Pilih gaya') + cfg.groups.map(function (g) {
            return '<div class="group"><div class="group-label">' + esc(g.label) + '</div><div class="chips" data-group="' + g.key + '">' +
                g.options.map(function (o) {
                    const on = g.multi ? S.sel[g.key].has(o.v) : S.sel[g.key] === o.v;
                    return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-v="' + o.v + '"><i class="fas fa-' + (o.icon || 'circle') + '"></i><span>' + esc(o.label) + '</span></button>';
                }).join('') + '</div>' +
                (g.options.some(function (o) { return o.custom; }) ?
                    '<div class="hidden" data-place-wrap style="margin-top:.6rem"><label class="upbox"><input type="file" accept="image/*,.heic,.heif" hidden data-slot="place">' +
                    '<div class="ph"><i class="fas fa-map-location-dot"></i><div class="t1">Upload foto lokasi impian</div><div class="t2">Foto tempatnya saja, tanpa orang, hasilnya paling bagus</div></div><img alt="Foto lokasi"></label>' +
                    '<button type="button" class="up-remove hidden" data-place-remove><i class="fas fa-trash"></i> Hapus foto lokasi</button></div>' : '') +
                '</div>';
        }).join('') + '</div>';
    }
    if (fieldsAllOpt) fieldsCard();
    if (!isText && !cfg.ratioAuto) {
        const rs = cfg.ratios || ['9:16', '3:4', '4:5', '1:1', '4:3', '16:9'];
        html += '<div class="card">' + stepHead('Rasio foto') + '<div class="ratio-grid" data-ratio-grid>' +
            rs.map(function (r) { return '<button type="button" class="chip' + (r === S.ratio ? ' on' : '') + '" data-ratio="' + r + '">' + r + '</button>'; }).join('') + '</div></div>';
    }
    if (!cfg.countFrom) {
        let cs = '';
        for (let k = 1; k <= maxCount; k++) cs += '<button type="button" class="chip' + (k === S.count ? ' on' : '') + '" data-count="' + k + '">' + k + '</button>';
        html += '<div class="card">' + stepHead(isText ? 'Jumlah versi' : 'Jumlah hasil') + '<div class="count-grid" data-count-grid style="grid-template-columns:repeat(' + Math.min(maxCount, 6) + ',1fr)">' + cs + '</div></div>';
    }
    html += '<div class="gen-wrap"><button type="button" class="btn-main" data-generate><i class="fas fa-wand-magic-sparkles"></i><span>' + (isText ? 'Buat Teks' : 'Buat Foto') + '</span></button></div>';
    html += '</div><div class="col-out"><div class="card">' +
        '<div class="out-head"><div><h2>Hasil</h2><div class="count" data-out-count></div></div>' +
        (isText ? '' : '<button type="button" class="btn-ghost hidden" data-download-all><i class="fas fa-download"></i> Unduh semua</button>') + '</div>' +
        '<div class="empty" data-empty><i class="fas fa-' + cfg.icon + '"></i><h3>Belum ada hasil</h3><div>' + (isText ? 'Isi data lalu tekan "Buat Teks".' : 'Lengkapi pilihan di kiri lalu tekan "Buat Foto".') + '</div></div>' +
        '<div class="results' + (isText ? ' text-mode' : '') + ' hidden" data-results></div></div>' +
        '<div class="tips"><h3><i class="fas fa-lightbulb"></i> Tips</h3><ul>' + (cfg.tips || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>' +
        '</div></div></section>';

    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    const host = wrap.firstChild;
    document.getElementById('panels').appendChild(host);

    const $ = function (sel) { return host.querySelector(sel); };
    const grid = $('[data-results]');
    const genBtn = $('[data-generate]');
    const outCount = $('[data-out-count]');
    const dlAll = $('[data-download-all]');

    if (cfg.input === 'couple') renderCoupleUploader($('[data-couple-host]'));
    if (cfg.input === 'single') {
        const box = $('[data-single]');
        const inp = box.querySelector('input');
        const rm = $('[data-single-remove]');
        inp.addEventListener('change', async function () {
            const file = inp.files && inp.files[0];
            if (!file) return;
            box.insertAdjacentHTML('beforeend', '<div class="busy"><div class="spinner"></div></div>');
            try {
                S.single = await processFile(file);
                box.querySelector('img').src = S.single.url;
                box.classList.add('has-image');
                rm.classList.remove('hidden');
            } catch (e) {
                toast(e && e.message === 'SIZE' ? 'Ukuran foto maksimal 20 MB.' : 'Foto tidak bisa dibaca. Coba format JPG atau PNG.', 'error');
            } finally {
                const b = box.querySelector('.busy'); if (b) b.remove();
                inp.value = '';
            }
        });
        rm.addEventListener('click', function () {
            S.single = null;
            box.classList.remove('has-image');
            box.querySelector('img').removeAttribute('src');
            rm.classList.add('hidden');
        });
    }
    host.querySelectorAll('[data-place-wrap]').forEach(function (pw) {
        const box = pw.querySelector('.upbox');
        const inp = box.querySelector('input');
        const rm = pw.querySelector('[data-place-remove]');
        inp.addEventListener('change', async function () {
            const file = inp.files && inp.files[0];
            if (!file) return;
            box.insertAdjacentHTML('beforeend', '<div class="busy"><div class="spinner"></div></div>');
            try {
                S.place = await processFile(file);
                box.querySelector('img').src = S.place.url;
                box.classList.add('has-image');
                rm.classList.remove('hidden');
            } catch (e) {
                toast(e && e.message === 'SIZE' ? 'Ukuran foto maksimal 20 MB.' : 'Foto tidak bisa dibaca. Coba format JPG atau PNG.', 'error');
            } finally {
                const b = box.querySelector('.busy'); if (b) b.remove();
                inp.value = '';
            }
        });
        rm.addEventListener('click', function () {
            S.place = null;
            box.classList.remove('has-image');
            box.querySelector('img').removeAttribute('src');
            rm.classList.add('hidden');
        });
    });
    host.querySelectorAll('[data-group]').forEach(function (el) {
        const g = cfg.groups.find(function (x) { return x.key === el.dataset.group; });
        el.addEventListener('click', function (e) {
            const b = e.target.closest('button[data-v]');
            if (!b) return;
            const v = b.dataset.v;
            if (g.multi) {
                const set = S.sel[g.key];
                if (set.has(v)) { set.delete(v); b.classList.remove('on'); }
                else {
                    if (cfg.maxPick && set.size >= cfg.maxPick) { toast('Maksimal ' + cfg.maxPick + ' pilihan sekali buat.', 'error'); return; }
                    set.add(v); b.classList.add('on');
                }
            } else {
                S.sel[g.key] = v;
                el.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
                const pw = el.parentElement.querySelector('[data-place-wrap]');
                if (pw) pw.classList.toggle('hidden', !(optionOf(g, v) || {}).custom);
            }
        });
    });
    const rg = $('[data-ratio-grid]');
    if (rg) rg.addEventListener('click', function (e) {
        const b = e.target.closest('button[data-ratio]'); if (!b) return;
        S.ratio = b.dataset.ratio;
        rg.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
    const cg = $('[data-count-grid]');
    if (cg) cg.addEventListener('click', function (e) {
        const b = e.target.closest('button[data-count]'); if (!b) return;
        S.count = parseInt(b.dataset.count, 10);
        cg.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    });

    function readFields() {
        const f = {};
        host.querySelectorAll('[data-field]').forEach(function (el) { f[el.dataset.field] = el.value.trim(); });
        return f;
    }
    function optionOf(g, v) { return g.options.find(function (o) { return o.v === v; }); }
    function planSelections(n) {
        const bags = {};
        const plans = [];
        for (let i = 0; i < n; i++) {
            const sel = {};
            (cfg.groups || []).forEach(function (g) {
                if (g.multi) {
                    const arr = Array.from(S.sel[g.key]);
                    sel[g.key] = optionOf(g, arr[i % arr.length]);
                } else if (S.sel[g.key] === 'acak') {
                    if (!bags[g.key] || !bags[g.key].length) bags[g.key] = shuffle(g.options.filter(function (o) { return o.v !== 'acak' && !o.custom; }));
                    sel[g.key] = bags[g.key].pop();
                } else {
                    sel[g.key] = optionOf(g, S.sel[g.key]);
                }
            });
            plans.push(sel);
        }
        return plans;
    }

    function setCount() {
        const ok = S.results.filter(Boolean).length;
        outCount.textContent = isText ? (ok ? ok + ' versi' : '') : (S.jobs.length ? ok + ' dari ' + S.jobs.length + ' foto' : '');
        if (dlAll) dlAll.classList.toggle('hidden', ok === 0);
    }
    function cardEl(i) { return grid.querySelector('[data-card="' + i + '"]'); }
    function paintLoading(i, note) {
        const job = S.jobs[i];
        cardEl(i).innerHTML = '<div class="rload"><div class="spinner"></div><div>' + esc(note || 'Sedang dibuat...') + '</div>' + (job && job.label ? '<div><b>' + esc(job.label) + '</b></div>' : '') + '</div>';
    }
    function paintFail(i, err) {
        const job = S.jobs[i];
        cardEl(i).innerHTML = '<div class="rfail"><i class="fas fa-circle-exclamation" style="font-size:1.6rem"></i>' +
            (job && job.label ? '<b>' + esc(job.label) + '</b>' : '') + '<div>' + esc(ERR_MSG[err && err.code] || 'Gagal membuat hasil.') + '</div>' +
            '<button type="button" data-action="retry" data-i="' + i + '"><i class="fas fa-rotate-right"></i> Ulangi</button></div>';
    }
    function paintImage(i) {
        const r = S.results[i];
        cardEl(i).innerHTML = '<span class="rnum">#' + (i + 1) + '</span><img src="' + r.url + '" alt="Hasil ' + (i + 1) + '" data-action="preview" data-i="' + i + '">' +
            (r.label ? '<div class="rlabel">' + esc(r.label) + '</div>' : '') +
            '<div class="ractions">' +
            '<button type="button" class="icon-btn prev" data-action="preview" data-i="' + i + '" title="Lihat besar" aria-label="Lihat besar"><i class="fas fa-magnifying-glass-plus"></i></button>' +
            '<button type="button" class="icon-btn regen" data-action="regen" data-i="' + i + '" title="Buat ulang" aria-label="Buat ulang"><i class="fas fa-rotate"></i></button>' +
            '<button type="button" class="icon-btn down" data-action="download" data-i="' + i + '" title="Unduh" aria-label="Unduh"><i class="fas fa-download"></i></button></div>';
    }
    function paintText(i) {
        const r = S.results[i];
        cardEl(i).innerHTML = '<span class="rnum">Versi ' + (i + 1) + '</span><pre class="txt-out"></pre>' +
            '<div class="ractions"><button type="button" class="icon-btn copy" data-action="copy" data-i="' + i + '" title="Salin teks" aria-label="Salin teks"><i class="fas fa-copy"></i></button></div>';
        cardEl(i).querySelector('pre').textContent = r.text;
    }

    async function runImageJob(i) {
        const job = S.jobs[i];
        const out = await callGemini(IMG_MODEL, job.parts, { image: true, ratio: job.ratio });
        S.results[i] = { b64: out.b64, mime: out.mime, url: 'data:' + out.mime + ';base64,' + out.b64, label: job.label, filename: 'prewed-' + cfg.id + '-' + Date.now() + '-' + (i + 1) + (out.mime === 'image/jpeg' ? '.jpg' : '.png') };
        paintImage(i);
        setCount();
    }
    async function runPicks(indices) {
        const failed = {};
        let pending = indices.slice();
        let attempt = 0;
        while (pending.length && attempt < MAX_ATTEMPTS) {
            attempt++;
            if (attempt > 1) {
                pending.forEach(function (i) { paintLoading(i, 'Mencoba lagi (' + attempt + '/' + MAX_ATTEMPTS + ')...'); });
                await sleep(2500 * (attempt - 1));
            }
            const queue = pending.slice();
            const next = [];
            await Promise.all(Array.from({ length: Math.min(POOL, queue.length) }, async function () {
                while (queue.length) {
                    const i = queue.shift();
                    try { await runImageJob(i); delete failed[i]; }
                    catch (err) { failed[i] = err; if (RETRYABLE[err && err.code]) next.push(i); }
                }
            }));
            pending = next;
        }
        const failedIdx = Object.keys(failed).map(Number);
        failedIdx.forEach(function (i) { paintFail(i, failed[i]); });
        if (failedIdx.length && failedIdx.length === indices.length) toast(ERR_MSG[failed[failedIdx[0]].code] || 'Gagal membuat hasil.', 'error', 7000);
        else if (failedIdx.length) toast(failedIdx.length + ' dari ' + indices.length + ' hasil gagal. Tekan "Ulangi" di kartu merah.', 'error');
        return failedIdx;
    }

    async function generate() {
        if (S.busy) return;
        S.busy = true;
        genBtn.disabled = true;
        try {
            if (cfg.input === 'couple' && !coupleReady()) { toast(COUPLE.mode === 'together' ? 'Upload dulu foto kalian berdua.' : 'Upload dulu foto pria dan foto wanita.', 'error'); return; }
            if (cfg.input === 'single' && !S.single) { toast('Upload dulu fotonya.', 'error'); return; }
            const usePlace = (cfg.groups || []).some(function (g) { return !g.multi && (optionOf(g, S.sel[g.key]) || {}).custom; });
            if (usePlace && !S.place) { toast('Upload dulu foto lokasi impiannya.', 'error'); return; }
            const f = readFields();
            const missing = (cfg.require || []).filter(function (k) { return !f[k]; });
            if (missing.length) {
                const names = missing.map(function (k) { return cfg.fields.find(function (x) { return x.key === k; }).label; });
                toast('Lengkapi dulu: ' + names.join(', ') + '.', 'error');
                return;
            }
            if (cfg.countFrom && S.sel[cfg.countFrom].size === 0) { toast('Pilih minimal satu pilihan dulu.', 'error'); return; }

            const n = cfg.countFrom ? S.sel[cfg.countFrom].size : S.count;
            const ratio = cfg.ratioAuto && S.single ? nearestRatio(S.single.w, S.single.h) : S.ratio;
            const cp = cfg.input === 'couple' ? coupleParts() : null;
            const imgs = (cfg.input === 'couple' ? cp.images : (cfg.input === 'single' ? [S.single] : [])).concat(usePlace ? [S.place] : []);
            const imageParts = imgs.map(function (im) { return { inlineData: { mimeType: im.mime, data: im.b64 } }; });

            S.results = [];
            grid.innerHTML = '';
            $('[data-empty]').classList.add('hidden');
            grid.classList.remove('hidden');

            if (isText) {
                S.jobs = [{}];
                const sel = planSelections(1)[0];
                const prompt = cfg.build({ sel: sel, f: f, i: 0, n: n });
                grid.innerHTML = '<div class="rcard" data-card="0"></div>';
                paintLoading(0, 'Menulis ' + n + ' versi...');
                let out = null, lastErr = null;
                for (let a = 1; a <= MAX_ATTEMPTS && !out; a++) {
                    try { out = await callGemini(TXT_MODEL, [{ text: prompt }]); }
                    catch (err) { lastErr = err; if (!RETRYABLE[err.code]) break; await sleep(2000 * a); }
                }
                if (!out) {
                    grid.innerHTML = '';
                    grid.classList.add('hidden');
                    $('[data-empty]').classList.remove('hidden');
                    toast(ERR_MSG[lastErr && lastErr.code] || 'Gagal membuat teks.', 'error', 7000);
                    return;
                }
                const parts = out.text.split(/\n\s*={3,}\s*\n?/).map(function (s) { return s.replace(/\*\*/g, '').trim(); }).filter(Boolean);
                S.jobs = parts.map(function () { return {}; });
                grid.innerHTML = parts.map(function (_, i) { return '<div class="rcard" data-card="' + i + '"></div>'; }).join('');
                parts.forEach(function (t, i) { S.results[i] = { text: t }; paintText(i); });
                setCount();
                return;
            }

            const plans = planSelections(n);
            S.jobs = plans.map(function (sel, i) {
                const ctx = { sel: sel, f: f, i: i, n: n, ratio: ratio, who: cp && cp.who, lock: cp && cp.lock };
                return { parts: [{ text: cfg.build(ctx) }].concat(imageParts), ratio: ratio, label: cfg.label ? cfg.label(ctx) : '' };
            });
            grid.innerHTML = S.jobs.map(function (_, i) { return '<div class="rcard" data-card="' + i + '"></div>'; }).join('');
            S.jobs.forEach(function (_, i) { paintLoading(i); });
            setCount();
            await runPicks(S.jobs.map(function (_, i) { return i; }));
            setCount();
        } finally {
            S.busy = false;
            genBtn.disabled = false;
        }
    }
    genBtn.addEventListener('click', generate);

    grid.addEventListener('click', async function (e) {
        const b = e.target.closest('[data-action]');
        if (!b) return;
        const i = parseInt(b.dataset.i, 10);
        const action = b.dataset.action;
        if (action === 'preview') { if (S.results[i]) previewImage(S.results[i].url); }
        else if (action === 'download') { if (S.results[i]) downloadItem(S.results[i]); }
        else if (action === 'copy') { if (S.results[i]) copyText(S.results[i].text); }
        else if (action === 'regen' || action === 'retry') {
            if (S.busy || !S.jobs[i]) return;
            S.busy = true; genBtn.disabled = true;
            const previous = S.results[i];
            try {
                S.results[i] = null;
                setCount();
                paintLoading(i);
                const failed = await runPicks([i]);
                if (failed.length && previous) {
                    S.results[i] = previous;
                    paintImage(i);
                    toast('Buat ulang gagal, foto sebelumnya tetap disimpan.', 'error');
                }
                setCount();
            } finally { S.busy = false; genBtn.disabled = false; }
        }
    });
    if (dlAll) dlAll.addEventListener('click', function () { downloadMany(S.results.filter(Boolean)); });

    hosts[cfg.id] = host;
    return host;
}

const coupleHosts = [];
function renderCoupleUploader(el) {
    coupleHosts.push(el);
    el.addEventListener('click', function (e) {
        const m = e.target.closest('[data-mode]');
        if (m) { COUPLE.mode = m.dataset.mode; document.dispatchEvent(new Event('couple-changed')); return; }
        const r = e.target.closest('[data-remove]');
        if (r) { COUPLE[r.dataset.remove] = null; document.dispatchEvent(new Event('couple-changed')); }
    });
    el.addEventListener('change', async function (e) {
        const inp = e.target.closest('input[data-slot]');
        if (!inp || !inp.files || !inp.files[0]) return;
        const slot = inp.dataset.slot;
        const box = inp.closest('.upbox');
        box.insertAdjacentHTML('beforeend', '<div class="busy"><div class="spinner"></div></div>');
        try {
            COUPLE[slot] = await processFile(inp.files[0]);
            document.dispatchEvent(new Event('couple-changed'));
        } catch (err) {
            const b = box.querySelector('.busy'); if (b) b.remove();
            toast(err && err.message === 'SIZE' ? 'Ukuran foto maksimal 20 MB.' : 'Foto tidak bisa dibaca. Coba format JPG atau PNG.', 'error');
        }
    });
    paintCouple(el);
}
function upBox(slot, t1, icon) {
    const img = COUPLE[slot];
    return '<div><label class="upbox' + (img ? ' has-image' : '') + '"><input type="file" accept="image/*,.heic,.heif" hidden data-slot="' + slot + '">' +
        '<div class="ph"><i class="fas fa-' + icon + '"></i><div class="t1">' + t1 + '</div><div class="t2">JPG, PNG, HEIC</div></div>' +
        '<img alt="Foto"' + (img ? ' src="' + img.url + '"' : '') + '></label>' +
        (img ? '<button type="button" class="up-remove" data-remove="' + slot + '"><i class="fas fa-trash"></i> Hapus</button>' : '') + '</div>';
}
function paintCouple(el) {
    const together = COUPLE.mode === 'together';
    el.innerHTML = '<div class="mode-switch">' +
        '<button type="button" data-mode="together" class="' + (together ? 'on' : '') + '"><i class="fas fa-user-group"></i> 1 foto berdua</button>' +
        '<button type="button" data-mode="separate" class="' + (!together ? 'on' : '') + '"><i class="fas fa-images"></i> 2 foto terpisah</button></div>' +
        (together ? '<div class="up-grid">' + upBox('together', 'Upload foto berdua', 'user-group') + '</div>' :
            '<div class="up-grid two">' + upBox('man', 'Foto pria', 'person') + upBox('woman', 'Foto wanita', 'person-dress') + '</div>');
}
document.addEventListener('couple-changed', function () { coupleHosts.forEach(paintCouple); });

function buildNav() {
    const nav = document.getElementById('sidebar-nav');
    let lastSection = null;
    let html = '';
    FEATURES.forEach(function (f) {
        if (f.section !== lastSection) { html += '<div class="nav-section">' + esc(f.section) + '</div>'; lastSection = f.section; }
        html += '<button type="button" class="nav-btn" data-tab="' + f.id + '"><i class="fas fa-' + f.icon + '"></i><span>' + esc(f.title) + '</span></button>';
    });
    nav.innerHTML = html;
    nav.addEventListener('click', function (e) {
        const b = e.target.closest('[data-tab]');
        if (b) switchTab(b.dataset.tab);
    });
}
function switchTab(id) {
    if (!hosts[id]) return;
    Object.keys(hosts).forEach(function (k) { hosts[k].classList.toggle('hidden', k !== id); });
    document.querySelectorAll('#sidebar-nav [data-tab]').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === id); });
    const f = FEATURES.find(function (x) { return x.id === id; });
    document.getElementById('topbar-title').textContent = f ? f.title : APP_NAME;
    currentTab = id;
    document.body.classList.remove('nav-open');
    window.scrollTo(0, 0);
}

let appStarted = false;
function startApp(email) {
    document.getElementById('login-overlay').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
    document.getElementById('user-email').textContent = email || 'Mode uji';
    if (appStarted) return;
    appStarted = true;
    buildNav();
    FEATURES.forEach(createFeatureTab);
    switchTab(FEATURES[0].id);
}

function deviceToken() {
    let t = null;
    try { t = localStorage.getItem(LS_DEVICE); } catch (e) {}
    if (!t) {
        t = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
        try { localStorage.setItem(LS_DEVICE, t); } catch (e) {}
    }
    return t;
}
function loadSession() { try { const s = JSON.parse(localStorage.getItem(LS_SESSION) || 'null'); return s && s.email ? s : null; } catch (e) { return null; } }
function saveSession(s) { try { localStorage.setItem(LS_SESSION, JSON.stringify(s)); } catch (e) {} }
function clearSession() { try { localStorage.removeItem(LS_SESSION); } catch (e) {} }
async function callBackend(action, params) {
    const url = new URL(BACKEND_URL);
    url.searchParams.set('action', action);
    url.searchParams.set('app_secret', APP_SECRET);
    Object.keys(params || {}).forEach(function (k) { if (params[k] != null) url.searchParams.set(k, params[k]); });
    const res = await fetch(url.toString(), { method: 'GET', redirect: 'follow' });
    if (!res.ok) throw new Error('HTTP_' + res.status);
    return await res.json();
}
function backendErrorText(err) {
    if (err instanceof SyntaxError) return 'Server sedang sibuk. Tunggu sebentar lalu coba lagi.';
    return 'Tidak bisa terhubung ke server. Periksa internet, matikan VPN, atau buka lewat Chrome/Safari (bukan browser bawaan TikTok/IG/WA).';
}
function showLogin(msg) {
    document.getElementById('app').classList.add('hidden');
    document.getElementById('login-overlay').classList.remove('hidden');
    const er = document.getElementById('login-error');
    if (msg) { er.textContent = msg; er.classList.remove('hidden'); } else er.classList.add('hidden');
}
async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim().toLowerCase();
    const er = document.getElementById('login-error');
    er.classList.add('hidden');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { er.textContent = 'Format email belum benar.'; er.classList.remove('hidden'); return; }
    const btn = document.getElementById('login-btn');
    const span = btn.querySelector('span');
    btn.disabled = true; span.textContent = 'Memeriksa...';
    try {
        const r = await callBackend('login', { email: email, token: deviceToken() });
        if (r.status === 'SUKSES') {
            const s = { email: r.email || email, nama: r.nama || '', checkedAt: Date.now() };
            saveSession(s);
            startApp(s.email);
            toast('Selamat datang' + (s.nama ? ', ' + s.nama : '') + '!', 'success');
        } else {
            er.textContent = r.message || 'Login gagal.'; er.classList.remove('hidden');
        }
    } catch (err) {
        er.textContent = backendErrorText(err); er.classList.remove('hidden');
    } finally {
        btn.disabled = false; span.textContent = 'Masuk';
    }
}
async function checkSession(s) {
    try {
        const r = await callBackend('cek', { email: s.email, token: deviceToken() });
        if (r.status === 'VALID') { s.checkedAt = Date.now(); saveSession(s); return 'ok'; }
        return r.message || 'Sesi berakhir. Silakan masuk lagi.';
    } catch (e) { return 'ok'; }
}
async function handleLogout() {
    if (!(await uiConfirm('Keluar dari aplikasi di perangkat ini?', 'Keluar'))) return;
    const s = loadSession();
    if (s && BACKEND_URL) { try { await callBackend('logout', { email: s.email, token: deviceToken() }); } catch (e) {} }
    clearSession();
    showLogin();
}

document.addEventListener('DOMContentLoaded', async function () {
    document.querySelectorAll('[data-app-name]').forEach(function (el) { el.textContent = APP_NAME; });
    document.querySelectorAll('[data-app-version]').forEach(function (el) { el.textContent = 'v' + APP_VERSION; });
    document.title = APP_NAME;
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('logout-btn').addEventListener('click', handleLogout);
    document.getElementById('nav-open').addEventListener('click', function () { document.body.classList.add('nav-open'); });
    document.getElementById('nav-close').addEventListener('click', function () { document.body.classList.remove('nav-open'); });
    document.getElementById('nav-backdrop').addEventListener('click', function () { document.body.classList.remove('nav-open'); });

    if (!BACKEND_URL) {
        document.getElementById('dev-banner').classList.remove('hidden');
        startApp('');
        return;
    }
    const s = loadSession();
    if (!s) { showLogin(); return; }
    startApp(s.email);
    const res = await checkSession(s);
    if (res !== 'ok') { clearSession(); showLogin(res); return; }
    setInterval(async function () {
        const cur = loadSession();
        if (!cur) return;
        const r = await checkSession(cur);
        if (r !== 'ok') { clearSession(); showLogin(r); }
    }, SESSION_RECHECK_MS);
});

window.__prewed = { FEATURES: FEATURES, COUPLE: COUPLE, switchTab: switchTab };
})();
// === RELAY PRIBADI (Arul saja - Ctrl+Alt+Shift+U) ===
(function () {
    const APP_ID = 'prewed-studio';
    const KUNCI = 'relay_unggah_' + APP_ID;
    const JEDA = 2000;

    function cfg() {
        try {
            const c = JSON.parse(localStorage.getItem(KUNCI) || 'null');
            return (c && c.url && c.token) ? c : null;
        } catch (e) { return null; }
    }

    function kabar(pesan) {
        let el = document.getElementById('relay-kabar');
        if (!el) {
            el = document.createElement('div');
            el.id = 'relay-kabar';
            el.setAttribute('role', 'status');
            el.style.cssText = 'position:fixed;left:1rem;bottom:3.5rem;z-index:10003;max-width:min(22rem,80vw);'
                + 'padding:.5rem .75rem;border-radius:.5rem;background:#111827;color:#f9fafb;'
                + 'font:500 .8rem/1.35 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35);transition:opacity .3s';
            document.body.appendChild(el);
        }
        el.textContent = pesan;
        el.style.opacity = '1';
        clearTimeout(el._t);
        el._t = setTimeout(function () { el.style.opacity = '0'; }, 4000);
    }

    function terlihat(el) {
        if (!el || !el.isConnected) return false;
        if (el.offsetParent) return true;
        const r = el.getBoundingClientRect();
        return !!(r.width || r.height);
    }

    function wakil(inp) {
        if (terlihat(inp)) return inp;
        const lab = inp.closest('label');
        if (terlihat(lab)) return lab;
        return terlihat(inp.parentElement) ? inp.parentElement : null;
    }

    function cariSasaran(nama) {
        const m = /^([a-z]+)__/.exec(String(nama || ''));
        if (m) {
            const s = document.querySelector('input[type="file"][data-slot="' + m[1] + '"]');
            return (s && wakil(s)) ? s : null;
        }
        const calon = [].slice.call(document.querySelectorAll('input[type="file"]')).filter(wakil);
        return calon.length === 1 ? calon[0] : null;
    }

    function suntik(inp, berkas) {
        const dt = new DataTransfer();
        dt.items.add(berkas);
        try { inp.files = dt.files; } catch (e) { return false; }
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    async function ambilBerkas(c, it) {
        const r = await fetch(c.url + '/unduh?key=' + encodeURIComponent(it.key), { headers: { 'X-Relay-Token': c.token } });
        if (!r.ok) throw new Error('unduh');
        const blob = await r.blob();
        const nama = String(it.nama || ('relay-' + Date.now())).replace(/^[a-z]+__/, '');
        return new File([blob], nama, { type: it.tipe || blob.type || 'image/jpeg' });
    }

    let sibuk = false, diamkan = 0;
    async function putar() {
        const c = cfg();
        if (!c || sibuk || document.visibilityState !== 'visible') return;
        sibuk = true;
        try {
            const r = await fetch(c.url + '/kotak?app=' + encodeURIComponent(APP_ID), { headers: { 'X-Relay-Token': c.token } });
            if (!r.ok) return;
            const daftar = (await r.json()).items || [];
            if (!daftar.length) { diamkan = 0; return; }
            for (const it of daftar) {
                const inp = cariSasaran(it.nama);
                if (!inp) continue;
                const f = await ambilBerkas(c, it);
                if (!suntik(inp, f)) { kabar('Gagal memasukkan file.'); return; }
                fetch(c.url + '/hapus?key=' + encodeURIComponent(it.key), { method: 'DELETE', headers: { 'X-Relay-Token': c.token } }).catch(function () {});
                kabar('Masuk: ' + f.name);
                return;
            }
            if (Date.now() > diamkan) {
                kabar(daftar.length + ' file menunggu. Beri awalan nama man__ / woman__ / together__, atau buka menu dengan 1 kotak upload.');
                diamkan = Date.now() + 15000;
            }
        } catch (e) {
        } finally { sibuk = false; }
    }

    window.__prewedRelaySimpan = function (blob, nama) {
        const c = cfg();
        if (!c) return false;
        fetch(c.url + '/simpan?nama=' + encodeURIComponent(nama) + '&sub=prewed-studio', {
            method: 'POST',
            headers: { 'X-Relay-Token': c.token, 'Content-Type': blob.type || 'image/png' },
            body: blob
        }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
            kabar(r.ok && j.ok ? 'Tersimpan ke PC: ' + (j.nama || nama) : 'Simpan ke PC gagal.');
        }); }).catch(function () { kabar('Simpan ke PC gagal.'); });
        return true;
    };

    let jam = 0, chip = null;
    function segarkan() {
        const c = cfg();
        if (!c) {
            if (chip) { chip.remove(); chip = null; }
            if (jam) { clearInterval(jam); jam = 0; }
            return;
        }
        if (!chip) {
            chip = document.createElement('button');
            chip.type = 'button';
            chip.style.cssText = 'position:fixed;left:1rem;bottom:1rem;z-index:10002;padding:.35rem .7rem;border:0;border-radius:999px;'
                + 'background:#1f2937;color:#e5e7eb;cursor:pointer;font:600 .75rem/1 system-ui,sans-serif';
            chip.textContent = 'Relay';
            chip.addEventListener('click', buka);
            document.body.appendChild(chip);
        }
        if (!jam) jam = setInterval(putar, JEDA);
    }

    function buka() {
        if (document.getElementById('relay-panel')) return;
        const c = cfg() || {};
        const fld = 'width:100%;box-sizing:border-box;padding:.4rem;border-radius:.35rem;border:1px solid #374151;background:#1f2937;color:#f9fafb';
        const btn = 'padding:.4rem .75rem;border:0;border-radius:.35rem;background:#374151;color:#e5e7eb;cursor:pointer';
        const ov = document.createElement('div');
        ov.id = 'relay-panel';
        ov.style.cssText = 'position:fixed;inset:0;z-index:10004;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6);padding:1rem';
        ov.innerHTML = '<div style="background:#111827;color:#f9fafb;border-radius:.75rem;padding:1rem;width:min(26rem,100%);font:400 .85rem/1.4 system-ui,sans-serif">'
            + '<h3 style="margin:0 0 .6rem;font-size:.95rem">Relay pribadi</h3>'
            + '<label style="display:block;margin:.4rem 0 .15rem">URL relay</label><input id="relay-url" autocomplete="off" spellcheck="false" style="' + fld + '">'
            + '<label style="display:block;margin:.5rem 0 .15rem">Token</label><input id="relay-token" type="password" autocomplete="off" style="' + fld + '">'
            + '<p id="relay-msg" style="min-height:1.4em;margin:.5rem 0;color:#fbbf24;word-break:break-word"></p>'
            + '<div style="display:flex;gap:.4rem;justify-content:flex-end;flex-wrap:wrap">'
            + '<button id="relay-off" type="button" style="' + btn + '">Matikan</button>'
            + '<button id="relay-cancel" type="button" style="' + btn + '">Tutup</button>'
            + '<button id="relay-pair" type="button" style="' + btn + '">Pasangkan</button>'
            + '<button id="relay-save" type="button" style="' + btn + ';background:#2563eb;color:#fff">Simpan &amp; uji</button>'
            + '</div></div>';
        const url = ov.querySelector('#relay-url'), tok = ov.querySelector('#relay-token'), msg = ov.querySelector('#relay-msg');
        url.value = c.url || '';
        tok.value = c.token || '';
        let pasangId = 0;
        const tutup = function () { pasangId++; ov.remove(); segarkan(); };
        const alamat = function () { return url.value.trim().replace(/\/+$/, ''); };
        async function simpan() {
            const baru = { url: alamat(), token: tok.value.trim() };
            msg.textContent = 'menguji...';
            try {
                const r = await fetch(baru.url + '/ping', { headers: { 'X-Relay-Token': baru.token } });
                const j = await r.json();
                if (r.ok && j.ok) { localStorage.setItem(KUNCI, JSON.stringify(baru)); tutup(); kabar('Relay AKTIF'); return; }
            } catch (e) {}
            msg.textContent = 'Relay tidak terjangkau atau token salah.';
        }
        ov.querySelector('#relay-cancel').addEventListener('click', tutup);
        ov.querySelector('#relay-off').addEventListener('click', function () { localStorage.removeItem(KUNCI); tutup(); kabar('Relay dimatikan.'); });
        ov.querySelector('#relay-save').addEventListener('click', simpan);
        ov.querySelector('#relay-pair').addEventListener('click', async function () {
            const punyaku = ++pasangId;
            msg.textContent = 'meminta kode...';
            try {
                const r = await fetch(alamat() + '/pasang/mulai', { method: 'POST' });
                const j = await r.json();
                if (!(r.ok && j.ok)) throw new Error('mulai');
                msg.textContent = 'Kode: ' + j.code + ' - di PC: node scripts/penarik-relay.mjs --pasang ' + j.code;
                for (let i = 0; i < 150 && punyaku === pasangId; i++) {
                    await new Promise(function (res) { setTimeout(res, 2000); });
                    if (punyaku !== pasangId) return;
                    const k = await fetch(alamat() + '/pasang/cek?id=' + encodeURIComponent(j.id)).then(function (x) { return x.json(); }).catch(function () { return {}; });
                    if (k.siap && k.token) { tok.value = k.token; await simpan(); return; }
                }
                if (punyaku === pasangId) msg.textContent = 'Kode kedaluwarsa, minta kode baru.';
            } catch (e) {
                if (punyaku === pasangId) msg.textContent = 'Relay tidak terjangkau.';
            }
        });
        ov.addEventListener('click', function (e) { if (e.target === ov) tutup(); });
        document.body.appendChild(ov);
        url.focus();
    }

    document.addEventListener('keydown', function (e) {
        if (e.ctrlKey && e.altKey && e.shiftKey && e.code === 'KeyU') { e.preventDefault(); buka(); }
    });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') putar(); });
    segarkan();
})();
// === END RELAY PRIBADI ===
