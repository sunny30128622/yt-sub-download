const youtubeUrlInput = document.getElementById('youtubeUrl');
const downloadBtn = document.getElementById('downloadBtn');
const resultSection = document.getElementById('result-section');
const loading = document.getElementById('loading');
const errorMessage = document.getElementById('error-message');
const srtBtn = document.getElementById('srtBtn');
const vttBtn = document.getElementById('vttBtn');
const txtBtn = document.getElementById('txtBtn');

let currentSubtitles = null;

function showLoading() {
    loading.classList.remove('hidden');
    resultSection.classList.add('hidden');
    errorMessage.classList.add('hidden');
}

function hideLoading() {
    loading.classList.add('hidden');
}

function showResult(subtitles) {
    currentSubtitles = subtitles;
    resultSection.classList.remove('hidden');
    errorMessage.classList.add('hidden');
}

function showError() {
    errorMessage.classList.remove('hidden');
    resultSection.classList.add('hidden');
}

function extractVideoId(url) {
    const patterns = [
        /youtube\.com\/watch\?v=([^&]+)/,
        /youtube\.com\/embed\/([^?]+)/,
        /youtube\.com\/v\/([^?]+)/,
        /youtu\.be\/([^?]+)/,
        /youtube\.com\/shorts\/([^?]+)/,
        /youtube\.com\/live\/([^?]+)/
    ];

    for (const pattern of patterns) {
        const match = url.match(pattern);
        if (match) {
            return match[1];
        }
    }
    return null;
}

async function fetchSubtitles(videoId) {
    try {
        const response = await fetch(`/api/sub?videoId=${videoId}`);
        if (!response.ok) {
            throw new Error('Failed to fetch subtitles');
        }
        const data = await response.json();
        return data;
    } catch (error) {
        console.error('Error fetching subtitles:', error);
        throw error;
    }
}

function downloadFile(content, filename, contentType) {
    const blob = new Blob([content], { type: contentType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

downloadBtn.addEventListener('click', async () => {
    const url = youtubeUrlInput.value.trim();
    if (!url) {
        alert('请输入YouTube网址');
        return;
    }

    const videoId = extractVideoId(url);
    if (!videoId) {
        alert('请输入有效的YouTube网址');
        return;
    }

    showLoading();

    try {
        const subtitles = await fetchSubtitles(videoId);
        showResult(subtitles);
    } catch (error) {
        showError();
    } finally {
        hideLoading();
    }
});

youtubeUrlInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        downloadBtn.click();
    }
});

srtBtn.addEventListener('click', () => {
    if (currentSubtitles && currentSubtitles.srt) {
        downloadFile(currentSubtitles.srt, `subtitle_${currentSubtitles.videoId}.srt`, 'text/srt');
    }
});

vttBtn.addEventListener('click', () => {
    if (currentSubtitles && currentSubtitles.vtt) {
        downloadFile(currentSubtitles.vtt, `subtitle_${currentSubtitles.videoId}.vtt`, 'text/vtt');
    }
});

txtBtn.addEventListener('click', () => {
    if (currentSubtitles && currentSubtitles.txt) {
        downloadFile(currentSubtitles.txt, `subtitle_${currentSubtitles.videoId}.txt`, 'text/plain');
    }
});