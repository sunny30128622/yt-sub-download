const { createRequire } = require('module');
const require = createRequire(import.meta.url);
const axios = require('axios');
const http = require('http');
const https = require('https');

let undici = null;
try {
    undici = require('undici');
} catch (e) {
    console.warn('Undici not available, falling back to axios');
}

function formatTime(seconds) {
    const date = new Date(seconds * 1000);
    const hours = date.getUTCHours().toString().padStart(2, '0');
    const minutes = date.getUTCMinutes().toString().padStart(2, '0');
    const secondsPart = date.getUTCSeconds().toString().padStart(2, '0');
    const milliseconds = date.getUTCMilliseconds().toString().padStart(3, '0');
    return `${hours}:${minutes}:${secondsPart}.${milliseconds}`;
}

function formatTimeSRT(seconds) {
    const date = new Date(seconds * 1000);
    const hours = date.getUTCHours().toString().padStart(2, '0');
    const minutes = date.getUTCMinutes().toString().padStart(2, '0');
    const secondsPart = date.getUTCSeconds().toString().padStart(2, '0');
    const milliseconds = Math.floor(date.getUTCMilliseconds() / 10).toString().padStart(2, '0');
    return `${hours}:${minutes}:${secondsPart},${milliseconds}`;
}

function parseVTT(vttContent) {
    const lines = vttContent.split('\n');
    const subtitles = [];
    let i = 0;
    
    while (i < lines.length) {
        if (lines[i].startsWith('WEBVTT') || lines[i].trim() === '') {
            i++;
            continue;
        }
        
        const timeLine = lines[i].trim();
        if (timeLine.includes('-->')) {
            const [startStr, endStr] = timeLine.split('-->');
            const start = parseTimestamp(startStr.trim());
            const end = parseTimestamp(endStr.trim());
            i++;
            
            let text = '';
            while (i < lines.length && lines[i].trim() !== '') {
                text += lines[i].trim() + ' ';
                i++;
            }
            
            subtitles.push({
                start,
                end,
                text: text.trim()
            });
        }
        i++;
    }
    
    return subtitles;
}

function parseTimestamp(timestamp) {
    const parts = timestamp.split(':');
    const secondsParts = parts[2].split('.');
    
    const hours = parseInt(parts[0]) || 0;
    const minutes = parseInt(parts[1]) || 0;
    const seconds = parseInt(secondsParts[0]) || 0;
    const milliseconds = parseInt(secondsParts[1]) || 0;
    
    return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000;
}

function convertToSRT(subtitles) {
    return subtitles.map((sub, index) => {
        return `${index + 1}\n${formatTimeSRT(sub.start)} --> ${formatTimeSRT(sub.end)}\n${sub.text}\n`;
    }).join('\n');
}

function convertToVTT(subtitles) {
    let vtt = 'WEBVTT\n\n';
    vtt += subtitles.map(sub => {
        return `${formatTime(sub.start)} --> ${formatTime(sub.end)}\n${sub.text}\n`;
    }).join('\n');
    return vtt;
}

function convertToTXT(subtitles) {
    return subtitles.map(sub => sub.text).join('\n\n');
}

const defaultHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'Accept-Encoding': 'gzip, deflate, br',
    'Connection': 'keep-alive',
    'Cache-Control': 'max-age=0',
    'Sec-Ch-Ua': '"Not_A Brand";v="8", "Chromium";v="126", "Google Chrome";v="126"',
    'Sec-Ch-Ua-Mobile': '?0',
    'Sec-Ch-Ua-Platform': '"macOS"',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
    'Upgrade-Insecure-Requests': '1'
};

function createAxiosInstance() {
    const agentOptions = {
        keepAlive: true,
        keepAliveMsecs: 10000,
        maxSockets: 50,
        maxFreeSockets: 10
    };
    
    const httpAgent = new http.Agent(agentOptions);
    const httpsAgent = new https.Agent({ ...agentOptions, rejectUnauthorized: false });
    
    const proxyConfig = {};
    if (process.env.HTTP_PROXY) {
        proxyConfig.proxy = {
            host: new URL(process.env.HTTP_PROXY).hostname,
            port: parseInt(new URL(process.env.HTTP_PROXY).port) || 8080
        };
    }
    
    return axios.create({
        timeout: 30000,
        httpAgent,
        httpsAgent,
        ...proxyConfig,
        headers: defaultHeaders
    });
}

async function fetchWithUndici(url, options = {}) {
    if (!undici) {
        throw new Error('Undici not available');
    }
    
    const { request } = undici;
    const { headers = {}, timeout = 30000, ...otherOptions } = options;
    
    const mergedHeaders = { ...defaultHeaders, ...headers };
    
    const response = await request(url, {
        method: 'GET',
        headers: mergedHeaders,
        bodyTimeout: timeout,
        headersTimeout: timeout,
        ...otherOptions
    });
    
    const body = await response.body.text();
    
    return {
        data: body,
        status: response.statusCode,
        headers: response.headers
    };
}

async function fetchWithRetry(axiosInstance, url, options = {}, maxRetries = 3) {
    let lastError;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
            const response = await axiosInstance.get(url, options);
            return response;
        } catch (error) {
            lastError = error;
            console.warn(`Fetch attempt ${attempt + 1} failed for ${url}:`, error.message);
            if (attempt < maxRetries - 1) {
                await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt) * 1000));
            }
        }
    }
    throw lastError;
}

async function extractPlayerResponse(html) {
    const patterns = [
        /var\s+ytInitialPlayerResponse\s*=\s*({[\s\S]*?})\s*;/,
        /window\["ytInitialPlayerResponse"\]\s*=\s*({[\s\S]*?})\s*;/,
        /ytInitialPlayerResponse\s*=\s*({[\s\S]*?})\s*;/,
        /"initialPlayerResponse"\s*:\s*({[\s\S]*?})\s*(,|})/
    ];
    
    for (const pattern of patterns) {
        const match = html.match(pattern);
        if (match) {
            try {
                return JSON.parse(match[1]);
            } catch (e) {
                console.warn('Failed to parse player response with pattern:', pattern);
            }
        }
    }
    
    throw new Error('Cannot find player response');
}

async function flexibleFetch(url, options = {}, maxRetries = 3) {
    const axiosInstance = createAxiosInstance();
    const fetchMethods = [];
    
    if (undici) {
        fetchMethods.push(async () => {
            console.log(`Trying undici for: ${url}`);
            return await fetchWithUndici(url, options);
        });
    }
    
    fetchMethods.push(async () => {
        console.log(`Trying axios for: ${url}`);
        const axiosOptions = { ...options };
        if (options.params) {
            axiosOptions.params = options.params;
        }
        return await axiosInstance.get(url, axiosOptions);
    });
    
    let lastError;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        for (const fetchMethod of fetchMethods) {
            try {
                const response = await fetchMethod();
                return response;
            } catch (error) {
                lastError = error;
                console.warn(`Fetch attempt ${attempt + 1} failed with method ${fetchMethod.name || 'unknown'}:`, error.message);
            }
        }
        
        if (attempt < maxRetries - 1) {
            await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt) * 1000));
        }
    }
    
    throw lastError;
}

async function getYouTubeSubtitles(videoId) {
    const urls = [
        `https://www.youtube.com/watch?v=${videoId}&hl=zh-CN&gl=CN`,
        `https://www.youtube.com/embed/${videoId}?hl=zh-CN&gl=CN`,
        `https://www.youtube-nocookie.com/watch?v=${videoId}&hl=zh-CN&gl=CN`,
        `https://www.youtube.com/watch?v=${videoId}`,
        `https://www.youtube.com/embed/${videoId}`
    ];
    
    let html = null;
    let playerResponse = null;
    
    for (const url of urls) {
        try {
            console.log(`Trying URL: ${url}`);
            const response = await flexibleFetch(url);
            html = response.data;
            playerResponse = await extractPlayerResponse(html);
            if (playerResponse) break;
        } catch (error) {
            console.warn(`Failed to fetch from ${url}:`, error.message);
        }
    }
    
    if (!playerResponse) {
        throw new Error('Failed to fetch YouTube page');
    }
    
    if (!playerResponse.captions || !playerResponse.captions.playerCaptionsTracklistRenderer) {
        throw new Error('No captions available');
    }
    
    const captionTracks = playerResponse.captions.playerCaptionsTracklistRenderer.captionTracks;
    
    if (!captionTracks || captionTracks.length === 0) {
        throw new Error('No caption tracks available');
    }
    
    let selectedTrack = captionTracks.find(track => track.languageCode === 'zh-Hans') ||
                        captionTracks.find(track => track.languageCode === 'zh-CN') ||
                        captionTracks.find(track => track.languageCode === 'zh') ||
                        captionTracks[0];
    
    let captionUrl = selectedTrack.baseUrl;
    if (!captionUrl.startsWith('http')) {
        captionUrl = 'https://www.youtube.com' + captionUrl;
    }
    
    const captionUrls = [
        captionUrl,
        captionUrl.replace('www.youtube.com', 'www.youtube-nocookie.com'),
        captionUrl.replace('s.youtube.com', 'www.youtube-nocookie.com')
    ];
    
    let vttContent = null;
    for (const url of captionUrls) {
        try {
            const captionResponse = await flexibleFetch(url);
            vttContent = captionResponse.data;
            if (vttContent) break;
        } catch (error) {
            console.warn(`Failed to fetch caption from ${url}:`, error.message);
        }
    }
    
    if (!vttContent) {
        throw new Error('Failed to fetch caption content');
    }
    
    const subtitles = parseVTT(vttContent);
    
    if (subtitles.length === 0) {
        throw new Error('No subtitle content found');
    }
    
    return {
        srt: convertToSRT(subtitles),
        vtt: convertToVTT(subtitles),
        txt: convertToTXT(subtitles),
        videoId,
        language: selectedTrack.languageCode
    };
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }
    
    const { videoId } = req.query;
    
    if (!videoId) {
        return res.status(400).json({ error: 'videoId is required' });
    }
    
    try {
        const subtitles = await getYouTubeSubtitles(videoId);
        res.status(200).json(subtitles);
    } catch (error) {
        console.error('API Error:', error);
        res.status(500).json({ error: 'Failed to fetch subtitles' });
    }
};