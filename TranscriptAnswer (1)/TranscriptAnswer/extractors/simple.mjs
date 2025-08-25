/**
 * Simple keyword-based extractor for transcript analysis
 * Uses graded confidence scoring based on keyword coverage, proximity, and quality signals
 * Enhanced with speaker filtering to limit evidence to interviewee speakers only
 */

import { 
  chunkText,
  loadSpeakerAllowlist, 
  filterChunksBySpeaker 
} from '../nlp/vector.mjs';
import { selectActiveRubric, gradeWithRubric, gradeToConfidence } from '../nlp/scorer.mjs';
import fs from 'fs/promises';

// Common English stopwords to filter out
const STOPWORDS = new Set([
  'about', 'which', 'their', 'there', 'where', 'these', 'those',
  'would', 'could', 'should', 'because', 'between', 'across',
  'through', 'against', 'without', 'within', 'being', 'having',
  'doing', 'while', 'during', 'before', 'after'
]);

/**
 * Extract categorized keywords from question components
 * @param {string} questionText 
 * @param {string|null} intent
 * @param {string[]} subQuestions
 * @returns {Object} Categorized keywords
 */
function extractKeywords(questionText, intent, subQuestions = []) {
  const normalizeText = (text) => text
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length >= 5 && !STOPWORDS.has(word));
  
  // Extract primary keywords from main question
  const primaryKeywords = normalizeText(questionText).slice(0, 12);
  
  // Extract intent keywords
  const intentKeywords = intent 
    ? normalizeText(intent).filter(word => !primaryKeywords.includes(word)).slice(0, 10)
    : [];
  
  // Extract sub-question keywords
  const subQKeywords = subQuestions.length > 0
    ? normalizeText(subQuestions.join(' ')).filter(word => 
        !primaryKeywords.includes(word) && !intentKeywords.includes(word)
      ).slice(0, 10)
    : [];
  
  return {
    primary: primaryKeywords,
    intent: intentKeywords,
    subQuestions: subQKeywords,
    all: [...primaryKeywords, ...intentKeywords, ...subQKeywords]
  };
}

/**
 * Split text into sentences
 * @param {string} text 
 * @returns {string[]} Array of sentences
 */
function splitSentences(text) {
  return text
    .split(/[.!?]\s+|\n+/)
    .map(s => s.trim())
    .filter(s => s.length > 10); // Filter out very short fragments
}

/**
 * Check for directness markers in text
 * @param {string} text 
 * @returns {boolean}
 */
function hasDirectnessMarkers(text) {
  const directnessPatterns = [
    /\bwe (do|will|have|are)\b/i,
    /\bour (policy|target|baseline|approach|strategy)\s+is\b/i,
    /\bcurrently\b/i,
    /\bas of\b/i,
    /\bbaseline\s+(is|was)\b/i
  ];
  
  return directnessPatterns.some(pattern => pattern.test(text));
}

/**
 * Check for numeric specificity in text
 * @param {string} text 
 * @returns {boolean}
 */
function hasNumericSpecificity(text) {
  const numericPatterns = [
    /\b\d{4}\b/, // Years
    /\b\d+%\b/, // Percentages
    /\bNZ?\$\d+/i, // Currency
    /\b\d+\s*(million|thousand|billion)/i, // Large numbers
    /\b\d+\.\d+\b/ // Decimals
  ];
  
  return numericPatterns.some(pattern => pattern.test(text));
}

/**
 * Check for negation near keyword matches
 * @param {string} text 
 * @param {string[]} matchedKeywords
 * @returns {boolean}
 */
function hasNegationNearby(text, matchedKeywords) {
  const negationWords = ['no', 'not', "don't", "doesn't", "didn't", 'without', "can't", "won't", "isn't", "aren't"];
  const lowerText = text.toLowerCase();
  
  for (const keyword of matchedKeywords) {
    const keywordIndex = lowerText.indexOf(keyword.toLowerCase());
    if (keywordIndex === -1) continue;
    
    // Check words within 5 positions before and after the keyword
    const words = lowerText.split(/\s+/);
    const keywordWordIndex = words.findIndex(word => word.includes(keyword.toLowerCase()));
    
    if (keywordWordIndex !== -1) {
      const start = Math.max(0, keywordWordIndex - 5);
      const end = Math.min(words.length, keywordWordIndex + 6);
      const context = words.slice(start, end).join(' ');
      
      if (negationWords.some(neg => context.includes(neg))) {
        return true;
      }
    }
  }
  
  return false;
}

/**
 * Check for proximity/phrase matches (≥2 primary keywords in same sentence)
 * @param {string} sentence 
 * @param {string[]} primaryKeywords
 * @returns {boolean}
 */
function hasProximityMatch(sentence, primaryKeywords) {
  const lowerSentence = sentence.toLowerCase();
  const matchedKeywords = primaryKeywords.filter(keyword => 
    lowerSentence.includes(keyword.toLowerCase())
  );
  
  return matchedKeywords.length >= 2;
}

/**
 * Analyze transcript for evidence and compute graded confidence score
 * @param {string} transcriptText 
 * @param {Object} keywords
 * @param {string} intent
 * @param {string[]} subQuestions
 * @returns {Object} Analysis results
 */
function analyzeEvidence(transcriptText, keywords, intent, subQuestions) {
  const sentences = splitSentences(transcriptText);
  const evidenceSnippets = [];
  const matchedSentences = [];
  
  // Find matching sentences
  for (const sentence of sentences) {
    const lowerSentence = sentence.toLowerCase();
    let hasMatch = false;
    
    // Check for any keyword matches
    if (keywords.all.some(keyword => lowerSentence.includes(keyword.toLowerCase()))) {
      hasMatch = true;
    }
    
    if (hasMatch) {
      matchedSentences.push(sentence);
      
      // Trim to ~220 characters
      const trimmed = sentence.length > 220 
        ? sentence.substring(0, 217) + '...'
        : sentence;
      evidenceSnippets.push(trimmed);
      
      if (evidenceSnippets.length >= 3) break; // Max 3 evidence snippets
    }
  }
  
  if (evidenceSnippets.length === 0) {
    return {
      evidenceSnippets: [],
      confidence: 0.0,
      features: {}
    };
  }
  
  // Calculate coverage metrics
  const transcriptLower = transcriptText.toLowerCase();
  
  const matchedPrimary = keywords.primary.filter(kw => 
    transcriptLower.includes(kw.toLowerCase())
  );
  const primaryCoverage = keywords.primary.length > 0 
    ? matchedPrimary.length / keywords.primary.length 
    : 0;
  
  const matchedIntent = keywords.intent.filter(kw => 
    transcriptLower.includes(kw.toLowerCase())
  );
  const intentCoverage = keywords.intent.length > 0 
    ? matchedIntent.length / keywords.intent.length 
    : 0;
  
  const matchedSubQ = keywords.subQuestions.filter(kw => 
    transcriptLower.includes(kw.toLowerCase())
  );
  const subQCoverage = keywords.subQuestions.length > 0 
    ? matchedSubQ.length / keywords.subQuestions.length 
    : 0;
  
  // Check quality signals across all evidence
  const allEvidence = matchedSentences.join(' ');
  const proxPhraseMatch = matchedSentences.some(sentence => 
    hasProximityMatch(sentence, keywords.primary)
  );
  const numericSpecific = hasNumericSpecificity(allEvidence);
  const directnessMarkers = hasDirectnessMarkers(allEvidence);
  const negationNearby = hasNegationNearby(allEvidence, [...matchedPrimary, ...matchedIntent, ...matchedSubQ]);
  
  // Calculate graded confidence score
  let confidence = 0.10; // Base score
  
  // Evidence snippets: +0.05 each (up to 3)
  confidence += evidenceSnippets.length * 0.05;
  
  // Primary keyword coverage: coverage × 0.15
  confidence += primaryCoverage * 0.15;
  
  // Intent keyword coverage: coverage × 0.07
  confidence += intentCoverage * 0.07;
  
  // Sub-question keyword coverage: coverage × 0.05
  confidence += subQCoverage * 0.05;
  
  // Proximity/phrase match: +0.05
  if (proxPhraseMatch) {
    confidence += 0.05;
  }
  
  // Numeric specificity: +0.03
  if (numericSpecific) {
    confidence += 0.03;
  }
  
  // Directness markers: +0.03
  if (directnessMarkers) {
    confidence += 0.03;
  }
  
  // Negation penalty: -0.08
  if (negationNearby) {
    confidence -= 0.08;
  }
  
  // Clamp to 0.00–0.60 and round to 3 decimals
  confidence = Math.max(0.0, Math.min(0.60, confidence));
  confidence = Math.round(confidence * 1000) / 1000;
  
  return {
    evidenceSnippets,
    confidence,
    features: {
      evidenceCount: evidenceSnippets.length,
      primaryCoverage,
      intentCoverage,
      subQCoverage,
      proxPhraseMatch,
      numericSpecific,
      directnessMarkers,
      negationNearby
    }
  };
}

/**
 * Apply speaker filtering to transcript text
 * @param {string} transcriptText 
 * @returns {Promise<string>} Filtered transcript with interviewee speakers only
 */
async function filterTranscriptBySpeakers(transcriptText) {
  try {
    // Load speaker allowlist
    const speakerAllowlist = await loadSpeakerAllowlist();
    
    // Chunk the transcript to parse speakers
    const chunks = chunkText(transcriptText, 'Simple', 1000); // Large chunks for simple extractor
    
    // Filter by allowed speakers
    const filteredChunks = filterChunksBySpeaker(chunks, speakerAllowlist);
    
    // Reconstruct filtered text
    const filteredText = filteredChunks.map(chunk => chunk.text).join('\n\n');
    
    const excludedCount = chunks.length - filteredChunks.length;
    if (excludedCount > 0) {
      console.log(`🚫 Excluded ${excludedCount} chunks from vendor/sales speakers`);
    }
    
    return filteredText || transcriptText; // Fallback to original if no valid chunks
  } catch (error) {
    console.warn('⚠ Speaker filtering failed, using original transcript:', error.message);
    return transcriptText;
  }
}

/**
 * Simple extractor implementation with graded confidence scoring and speaker filtering
 * @param {string} transcriptText 
 * @param {Record<string, any>} questionsByCode 
 * @returns {Promise<Array>} Array of extracted answers
 */
export async function simpleExtractor(transcriptText, questionsByCode, options = {}) {
  console.log('🔍 Running simple keyword extractor...');
  
  // Apply speaker filtering to limit evidence to interviewee speakers only
  const filteredTranscript = await filterTranscriptBySpeakers(transcriptText);
  console.log(`👥 Applied speaker filtering (${filteredTranscript.length}/${transcriptText.length} chars retained)`);
  
  const results = [];
  
  for (const [code, questionData] of Object.entries(questionsByCode)) {
    const keywords = extractKeywords(
      questionData.question, 
      questionData.intent, 
      questionData.sub_questions || []
    );
    
    const analysis = analyzeEvidence(
      filteredTranscript, // Use filtered transcript
      keywords, 
      questionData.intent,
      questionData.sub_questions || []
    );
    
    let answer = null;
    
    if (analysis.evidenceSnippets.length > 0) {
      // Determine if direct or related based on primary coverage and proximity
      const isDirect = analysis.features.primaryCoverage >= 0.5 || analysis.features.proxPhraseMatch;
      answer = `(auto-draft, ${isDirect ? 'direct' : 'related'})`;
    }
    
    // Rubric integration for simple extractor (optional)
    let confidenceBaseline = analysis.confidence;
    let rubricGrade = null;
    let breakdown = null;
    let scoringMode = 'baseline';
    let finalConfidence = analysis.confidence;
    
    const isRubricEnabled = (process.env.RUBRIC_ON_FALLBACK === 'true' || 
                           (options && options.rubric === 'on')) &&
                          (process.env.RUBRIC_ENABLED === 'true' || 
                           (options && options.rubric === 'on'));
    
    if (isRubricEnabled && analysis.evidenceSnippets.length > 0) {
      try {
        // Load rubrics configuration
        const rubricsData = JSON.parse(await fs.readFile('./data/rubrics.json', 'utf8'));
        
        // Select appropriate rubric (default to global)
        const rubric = selectActiveRubric(code, 'discovery', rubricsData);
        
        // Grade with rubric
        const rubricResult = gradeWithRubric({
          question: questionData,
          intent: questionData.intent,
          subQs: questionData.sub_questions || [],
          evidenceSnippets: analysis.evidenceSnippets,
          answeredStatus: answer ? 'partial' : 'not_answered',
          rubric: rubric
        });
        
        rubricGrade = rubricResult.rubric_grade;
        breakdown = rubricResult.breakdown;
        
        // Apply confidence mapping
        const rubricConfidence = gradeToConfidence(rubricGrade);
        
        const isRubricStrict = process.env.RUBRIC_STRICT === 'true' || 
                              (options && options.rubricStrict === 'true');
        
        if (isRubricStrict) {
          finalConfidence = rubricConfidence;
          scoringMode = 'rubric';
        } else {
          // Hybrid: average baseline and rubric
          finalConfidence = (confidenceBaseline + rubricConfidence) * 0.5;
          scoringMode = 'hybrid';
        }
        
      } catch (rubricError) {
        console.warn(`⚠ Rubric processing failed for ${code}:`, rubricError.message);
        // Continue with baseline confidence - non-breaking
      }
    }

    // Build result with additive fields (no breaking changes)
    const result = {
      code,
      question: questionData.question,
      answer,
      evidence_snippets: analysis.evidenceSnippets,
      confidence: Math.round(finalConfidence * 1000) / 1000
    };
    
    // Add rubric fields only when enabled (additive)
    if (isRubricEnabled) {
      result.confidence_baseline = Math.round(confidenceBaseline * 1000) / 1000;
      result.scoring_mode = scoringMode;
      if (rubricGrade !== null) {
        result.rubric_grade = rubricGrade;
        result.breakdown = breakdown;
      }
    }
    
    results.push(result);
  }
  
  const foundAnswers = results.filter(r => r.answer !== null).length;
  console.log(`✓ Simple extraction completed: ${foundAnswers}/${results.length} questions with evidence`);
  
  return results;
}