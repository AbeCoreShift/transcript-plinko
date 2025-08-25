/**
 * Vector embeddings and semantic search utilities
 * Handles text chunking, embedding generation, and similarity search
 */

/**
 * Parse speaker information from text line
 * @param {string} line 
 * @returns {Object} Speaker info with label and clean text
 */
function parseSpeakerInfo(line) {
  // Common formats: "[00:12] CEO (Olivia): ...", "CEO: ...", "Olivia:", "AE (Liam): ..."
  const patterns = [
    /^\[(\d{2}:\d{2})\]\s*([^:]+?):\s*(.+)$/i, // [00:12] Speaker: text
    /^\[(\d{2}:\d{2})\]\s*([^()]+?)\s*\([^)]+\):\s*(.+)$/i, // [00:12] Role (Name): text
    /^([^:]+?):\s*(.+)$/i, // Speaker: text
    /^([^()]+?)\s*\([^)]+\):\s*(.+)$/i // Role (Name): text
  ];
  
  for (const pattern of patterns) {
    const match = line.match(pattern);
    if (match) {
      if (match.length === 4) {
        // Has timestamp
        return {
          timestamp: match[1],
          speaker_label: match[2].trim(),
          text: match[3].trim(),
          hasTimestamp: true
        };
      } else if (match.length === 3) {
        // No timestamp
        return {
          timestamp: null,
          speaker_label: match[1].trim(),
          text: match[2].trim(),
          hasTimestamp: false
        };
      }
    }
  }
  
  // No speaker pattern found
  return {
    timestamp: null,
    speaker_label: null,
    text: line.trim(),
    hasTimestamp: false
  };
}

/**
 * Split text into chunks with speaker attribution and sentence boundaries
 * @param {string} text 
 * @param {string} callId 
 * @param {number} maxTokens 
 * @returns {Array} Array of chunks with speaker metadata
 */
export function chunkText(text, callId, maxTokens = 180) {
  // Estimate tokens as ~4 characters per token
  const maxChars = maxTokens * 4;
  const minChars = Math.floor(maxChars * 0.6); // Minimum chunk size
  
  // Split into lines first to parse speakers
  const lines = text.split(/\n+/).map(l => l.trim()).filter(l => l.length > 0);
  
  const chunks = [];
  let currentChunk = '';
  let currentSpeaker = null;
  let currentTimestamp = null;
  let lineIndex = 0;
  let inheritanceWindow = 0; // Track lines since last clear speaker
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const speakerInfo = parseSpeakerInfo(line);
    
    // Update current speaker if we found a clear one
    if (speakerInfo.speaker_label) {
      currentSpeaker = speakerInfo.speaker_label;
      currentTimestamp = speakerInfo.timestamp || currentTimestamp;
      inheritanceWindow = 0;
    } else {
      inheritanceWindow++;
      // Reset speaker if inheritance window exceeded (safety: 3 lines)
      if (inheritanceWindow > 3) {
        currentSpeaker = null;
      }
    }
    
    const textToAdd = speakerInfo.text;
    if (!textToAdd || textToAdd.length < 10) continue;
    
    const potentialChunk = currentChunk ? `${currentChunk} ${textToAdd}` : textToAdd;
    
    if (potentialChunk.length <= maxChars) {
      currentChunk = potentialChunk;
    } else {
      // If current chunk meets minimum size, save it
      if (currentChunk.length >= minChars) {
        chunks.push({
          text: currentChunk,
          call_id: callId,
          speaker_label: currentSpeaker,
          timestamp: currentTimestamp || estimateTimestamp(lineIndex, lines.length),
          chunk_index: chunks.length,
          line_start: lineIndex,
          line_end: i - 1
        });
        lineIndex = i;
      }
      
      // Start new chunk with current text
      currentChunk = textToAdd;
    }
  }
  
  // Add final chunk if it exists
  if (currentChunk.length > 0) {
    chunks.push({
      text: currentChunk,
      call_id: callId,
      speaker_label: currentSpeaker,
      timestamp: currentTimestamp || estimateTimestamp(lineIndex, lines.length),
      chunk_index: chunks.length,
      line_start: lineIndex,
      line_end: lines.length - 1
    });
  }
  
  return chunks;
}

/**
 * Estimate timestamp based on sentence position
 * @param {number} sentenceIndex 
 * @param {number} totalSentences 
 * @returns {string} Timestamp in MM:SS format
 */
function estimateTimestamp(sentenceIndex, totalSentences) {
  // Assume average 30-minute call
  const totalMinutes = 30;
  const minutes = Math.floor((sentenceIndex / totalSentences) * totalMinutes);
  const seconds = Math.floor(((sentenceIndex / totalSentences) * totalMinutes % 1) * 60);
  
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * Calculate cosine similarity between two vectors
 * @param {number[]} vecA 
 * @param {number[]} vecB 
 * @returns {number} Similarity score (0-1)
 */
export function cosineSimilarity(vecA, vecB) {
  if (vecA.length !== vecB.length) {
    throw new Error('Vectors must have the same length');
  }
  
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  
  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dotProduct / denominator;
}

/**
 * Find most similar chunks using semantic search with optional keyword boost
 * @param {string} query 
 * @param {number[]} queryEmbedding 
 * @param {Array} chunks 
 * @param {Array} chunkEmbeddings 
 * @param {number} topK 
 * @returns {Array} Top-K most similar chunks with scores
 */
export function semanticSearch(query, queryEmbedding, chunks, chunkEmbeddings, topK = 8, intentThreshold = 0.3) {
  if (chunks.length !== chunkEmbeddings.length) {
    throw new Error('Chunks and embeddings arrays must have the same length');
  }
  
  const results = [];
  
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const embedding = chunkEmbeddings[i];
    
    // Calculate semantic similarity
    const semanticScore = cosineSimilarity(queryEmbedding, embedding);
    
    // Skip chunks below intent similarity threshold to drop off-topic snippets
    if (semanticScore < intentThreshold) {
      continue;
    }
    
    // Optional keyword boost for ties
    const keywordScore = calculateKeywordOverlap(query, chunk.text);
    
    // Combine scores (heavily weighted toward semantic)
    const finalScore = semanticScore * 0.9 + keywordScore * 0.1;
    
    results.push({
      ...chunk,
      semantic_score: semanticScore,
      keyword_score: keywordScore,
      final_score: finalScore
    });
  }
  
  // Sort by final score and return top-K
  return results
    .sort((a, b) => b.final_score - a.final_score)
    .slice(0, topK);
}

/**
 * Calculate simple keyword overlap for tie-breaking
 * @param {string} query 
 * @param {string} text 
 * @returns {number} Overlap score (0-1)
 */
function calculateKeywordOverlap(query, text) {
  const queryWords = new Set(
    query.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 4)
  );
  
  const textWords = new Set(
    text.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 4)
  );
  
  const intersection = new Set([...queryWords].filter(w => textWords.has(w)));
  return queryWords.size > 0 ? intersection.size / queryWords.size : 0;
}

/**
 * Load speaker allowlist configuration
 * @returns {Object} Speaker allowlist by call type
 */
export async function loadSpeakerAllowlist() {
  try {
    const fs = await import('fs');
    const path = await import('path');
    const { fileURLToPath } = await import('url');
    
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const allowlistPath = path.join(__dirname, '..', 'data', 'speaker_allowlist.json');
    
    if (fs.existsSync(allowlistPath)) {
      const data = fs.readFileSync(allowlistPath, 'utf8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.warn('⚠ Could not load speaker allowlist, using defaults');
  }
  
  // Default allowlist if file not found
  return {
    "Discovery": ["^CEO\\b", "^COO\\b", "^CFO\\b", "^CTO\\b", "^Head of\\b", "^Director\\b", "^VP\\b", "^Olivia\\b", "^James\\b", "^Priya\\b"],
    "Sales": ["^CEO\\b", "^COO\\b", "^CFO\\b", "^CTO\\b", "^Head of\\b", "^Director\\b", "^VP\\b", "^Olivia\\b", "^James\\b", "^Priya\\b"],
    "Onboarding": ["^CEO\\b", "^COO\\b", "^CFO\\b", "^CTO\\b", "^Head of\\b", "^Director\\b", "^VP\\b", "^Olivia\\b", "^James\\b", "^Priya\\b"]
  };
}

/**
 * Check if speaker is allowed for given call type
 * @param {string} speakerLabel 
 * @param {string} callId 
 * @param {Object} allowlist 
 * @returns {boolean} True if speaker is allowed
 */
export function isSpeakerAllowed(speakerLabel, callId, allowlist) {
  if (!speakerLabel || !callId || !allowlist[callId]) {
    return false;
  }
  
  const patterns = allowlist[callId];
  const cleanSpeaker = speakerLabel.trim().replace(/[^\w\s]/g, '');
  
  return patterns.some(pattern => {
    try {
      const regex = new RegExp(pattern, 'i');
      return regex.test(cleanSpeaker);
    } catch (error) {
      // Fallback to simple string matching if regex fails
      return cleanSpeaker.toLowerCase().includes(pattern.toLowerCase().replace(/[\^\\b]/g, ''));
    }
  });
}

/**
 * Filter chunks to only include allowed speakers
 * @param {Array} chunks 
 * @param {Object} allowlist 
 * @returns {Array} Filtered chunks
 */
export function filterChunksBySpeaker(chunks, allowlist) {
  const filtered = chunks.filter(chunk => {
    // If no speaker label, include for content-based transcripts (meeting notes, summaries)
    if (!chunk.speaker_label) {
      // Check if this looks like content rather than speaker dialog
      const text = chunk.text.toLowerCase();
      const isContent = text.includes('meeting') || text.includes('summary') || 
                       text.includes('notes') || text.includes('company') ||
                       text.startsWith('-') || text.startsWith('>') || text.startsWith('•');
      
      if (isContent) {
        return true; // Include content-based chunks
      }
      
      console.log(`🚫 Excluding chunk with no speaker label: "${chunk.text.substring(0, 50)}..."`);
      return false;
    }
    
    const isAllowed = isSpeakerAllowed(chunk.speaker_label, chunk.call_id, allowlist);
    if (!isAllowed) {
      console.log(`🚫 Excluding chunk from speaker '${chunk.speaker_label}' (call: ${chunk.call_id})`);
    }
    
    return isAllowed;
  });
  
  // If ALL chunks are excluded, log the detected speakers for debugging
  if (filtered.length === 0 && chunks.length > 0) {
    const detectedSpeakers = [...new Set(chunks.map(c => c.speaker_label).filter(s => s))];
    console.log(`⚠ All chunks excluded. Detected speakers: ${detectedSpeakers.join(', ')}`);
    console.log(`⚠ Available allowlist patterns for call types: ${Object.keys(allowlist).join(', ')}`);
    
    // Fallback: if no speakers detected but content exists, include chunks without speaker labels
    const hasContentChunks = chunks.some(c => !c.speaker_label && c.text.length > 50);
    if (hasContentChunks) {
      console.log(`📝 Fallback: Including content chunks without speaker labels`);
      return chunks.filter(c => !c.speaker_label && c.text.length > 50);
    }
  }
  
  return filtered;
}

/**
 * Build semantic query from question components
 * @param {Object} questionData 
 * @returns {string} Composed query text
 */
export function buildSemanticQuery(questionData) {
  const components = [
    questionData.question,
    questionData.intent || '',
    ...(questionData.sub_questions || [])
  ].filter(Boolean);
  
  return components.join(' ').trim();
}