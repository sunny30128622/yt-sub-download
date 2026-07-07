const { createRequire } = require('module');
const require = createRequire(import.meta.url);
const axios = require('axios');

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

async function getYouTubeSubtitles(videoId) {
    try {
        const response = await axios.get(`https://www.youtube.com/watch?v=${videoId}`, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            }
        });
        
        const html = response.data;
        
        const playerResponseMatch = html.match(/var\s+ytInitialPlayerResponse\s*=\s*({[\s\S]*?})\s*;/);
        if (!playerResponseMatch) {
            throw new Error('Cannot find player response');
        }
        
        const playerResponse = JSON.parse(playerResponseMatch[1]);
        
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
        
        const captionUrl = selectedTrack.baseUrl;
        
        const captionResponse = await axios.get(captionUrl);
        const vttContent = captionResponse.data;
        
        const subtitles = parseVTT(vttContent);
        
        return {
            srt: convertToSRT(subtitles),
            vtt: convertToVTT(subtitles),
            txt: convertToTXT(subtitles),
            videoId
        };
        
    } catch (error) {
        console.error('Error fetching subtitles:', error);
        throw error;
    }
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