/**
 * Enhanced LLM extractor with semantic understanding and cross-call reasoning
 * Uses embeddings for semantic search and intent-aware analysis
 */

import { openaiProvider } from '../llm_providers/openai.mjs';
import { simpleExtractor } from './simple.mjs';
import { 
  chunkText, 
  semanticSearch, 
  buildSemanticQuery,
  loadSpeakerAllowlist,
  filterChunksBySpeaker
} from '../nlp/vector.mjs';
import { aggregateEvidence, mergePartialAnswers, resolveConflicts } from '../nlp/aggregation.mjs';
import { selectActiveRubric, gradeWithRubric, gradeToConfidence } from '../nlp/scorer.mjs';
import fs from 'fs/promises';

/**
 * Session-level cache for embeddings
 */
let embeddingCache = new Map();

/**
 * Detect call type from transcript content
 * @param {string} transcriptText 
 * @param {number} index 
 * @returns {string} Call type
 */
function detectCallType(transcriptText, index) {
  const content = transcriptText.toLowerCase();
  
  // Simple heuristics for call type detection
  if (content.includes('discovery') || content.includes('initial') || content.includes('exploration')) {
    return 'Discovery';
  } else if (content.includes('sales') || content.includes('proposal') || content.includes('pricing')) {
    return 'Sales';
  } else if (content.includes('onboard') || content.includes('setup') || content.includes('implementation')) {
    return 'Onboarding';
  }
  
  // Fallback based on order (Discovery -> Sales -> Onboarding)
  const types = ['Discovery', 'Sales', 'Onboarding'];
  return types[index % types.length];
}

/**
 * Process and chunk multiple transcripts with speaker filtering
 * @param {Array} transcripts Array of transcript texts
 * @returns {Object} Processed chunks with metadata
 */
async function processTranscripts(transcripts) {
  console.log(`📄 Processing ${transcripts.length} transcript(s) into chunks...`);
  
  // Load speaker allowlist
  const speakerAllowlist = await loadSpeakerAllowlist();
  console.log(`👥 Loaded speaker allowlist for filtering`);
  
  const allChunks = [];
  
  for (let i = 0; i < transcripts.length; i++) {
    const transcript = transcripts[i];
    const callId = detectCallType(transcript, i);
    
    // Chunk with speaker attribution (120-220 tokens, sentence-aligned)
    const chunks = chunkText(transcript, callId, 170); // ~170 tokens per chunk
    console.log(`📋 Created ${chunks.length} chunks for ${callId} call`);
    
    // Filter by allowed speakers (interviewee only)
    const filteredChunks = filterChunksBySpeaker(chunks, speakerAllowlist);
    const excludedCount = chunks.length - filteredChunks.length;
    
    if (excludedCount > 0) {
      console.log(`🚫 Excluded ${excludedCount} chunks from vendor/sales speakers`);
    }
    
    allChunks.push(...filteredChunks);
  }
  
  return {
    chunks: allChunks,
    totalChunks: allChunks.length,
    callTypes: [...new Set(allChunks.map(c => c.call_id))],
    speakerFiltered: true
  };
}

/**
 * Generate or retrieve cached embeddings for chunks
 * @param {Array} chunks 
 * @returns {Promise<Array>} Array of embedding vectors
 */
async function getEmbeddings(chunks) {
  const cacheKey = chunks.map(c => c.text).join('|');
  
  if (embeddingCache.has(cacheKey)) {
    console.log('📋 Using cached embeddings');
    return embeddingCache.get(cacheKey);
  }
  
  console.log('🧠 Generating embeddings for chunks...');
  const textChunks = chunks.map(c => c.text);
  const embeddings = await openaiProvider.generateEmbeddings(textChunks);
  
  // Cache for session
  embeddingCache.set(cacheKey, embeddings);
  
  return embeddings;
}

/**
 * Calculate keyword overlap for question relevance
 * @param {string} transcriptText 
 * @param {string} questionText 
 * @returns {number} Overlap score
 */
function calculateKeywordOverlap(transcriptText, questionText) {
  const transcriptWords = new Set(
    transcriptText.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 4)
  );
  
  const questionWords = questionText.toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 4);
  
  const matches = questionWords.filter(word => transcriptWords.has(word));
  return matches.length / Math.max(questionWords.length, 1);
}

/**
 * Select most relevant questions based on keyword overlap
 * @param {string} transcriptText 
 * @param {Record<string, any>} questionsByCode 
 * @param {number} maxQuestions 
 * @returns {Array} Top relevant questions
 */
function selectRelevantQuestions(transcriptText, questionsByCode, maxQuestions = 50) {
  const questions = Object.entries(questionsByCode).map(([code, data]) => ({
    code,
    ...data,
    overlap: calculateKeywordOverlap(transcriptText, data.question + ' ' + (data.sub_questions?.join(' ') || ''))
  }));
  
  return questions
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, maxQuestions);
}

/**
 * Enhanced LLM extractor with semantic understanding
 * @param {string|Array} transcriptInput Single transcript or array of transcripts
 * @param {Record<string, any>} questionsByCode 
 * @returns {Promise<Object>} Object with results and metadata
 */
export async function llmExtractor(transcriptInput, questionsByCode, options = {}) {
  console.log('🤖 Running LLM extractor with semantic understanding...');
  
  // Fail fast if no API key
  if (!process.env.OPENAI_API_KEY) {
    console.log('✗ No OpenAI API key found, cannot use AI extractor');
    return {
      used_ai: false,
      fallback_reason: 'no_api_key',
      results: []
    };
  }
  
  try {
    // Handle single transcript or multiple transcripts
    const transcripts = Array.isArray(transcriptInput) ? transcriptInput : [transcriptInput];
    const combinedTranscript = transcripts.join('\n\n--- NEXT CALL ---\n\n');
    
    // Process transcripts into chunks with speaker filtering
    const { chunks, totalChunks, callTypes } = await processTranscripts(transcripts);
    console.log(`📊 Total chunks: ${totalChunks}, Call types: ${callTypes.join(', ')}`);
    
    // Check if we have sufficient evidence after filtering
    if (chunks.length === 0) {
      console.log('✗ No chunks remaining after speaker filtering - cannot proceed with AI analysis');
      return {
        used_ai: false,
        fallback_reason: 'zero_evidence_after_filters',
        results: []
      };
    } else if (chunks.length < 2) {
      console.log('⚠ Limited evidence after speaker filtering, proceeding with available chunks');
    }
    
    // Generate embeddings for all chunks
    const chunkEmbeddings = await getEmbeddings(chunks);
    
    // Select relevant questions for processing
    const relevantQuestions = selectRelevantQuestions(combinedTranscript, questionsByCode, 50);
    console.log(`📊 Selected ${relevantQuestions.length} most relevant questions for analysis`);
    
    const results = [];
    
    // Process each question with semantic search
    for (const questionData of relevantQuestions) {
      try {
        // Build semantic query
        const query = buildSemanticQuery(questionData);
        
        // Generate query embedding
        const queryEmbeddings = await openaiProvider.generateEmbeddings([query]);
        const queryEmbedding = queryEmbeddings[0];
        
        // Semantic search for relevant chunks with intent threshold filtering
        const relevantChunks = semanticSearch(query, queryEmbedding, chunks, chunkEmbeddings, 8, 0.25);
        
        let answer = null;
        let evidenceSnippets = [];
        let confidence = 0.0;
        let answeredStatus = 'not_answered';
        let answeredInCalls = [];
        let intentUsed = questionData.intent ? questionData.intent.split('(')[0].trim() : null;
        
        if (relevantChunks.length > 0) {
          // Use Assistant/Responses-based structured reasoning
          const llmResult = await openaiProvider.analyzeQuestionWithEvidence(questionData, relevantChunks);
          
          if (llmResult && llmResult.answered_status !== 'not_answered') {
            answer = llmResult.answer;
            answeredStatus = llmResult.answered_status;
            confidence = llmResult.confidence || 0.0;
            
            // Process evidence spans from structured output
            const evidenceSpans = llmResult.evidence_spans || [];
            answeredInCalls = llmResult.answered_in_calls || [];
            
            // Convert evidence spans to legacy format for compatibility
            evidenceSnippets = evidenceSpans.map(span => ({
              text: span.snippet,
              call_id: span.call_id,
              timestamp: span.timestamp || null,
              quality_score: confidence // Use overall confidence as quality indicator
            }));
          }
        }

        // Rubric integration (safe hook - append only)
        let confidenceBaseline = confidence;
        let rubricGrade = null;
        let breakdown = null;
        let scoringMode = 'baseline';
        
        const isRubricEnabled = process.env.RUBRIC_ENABLED === 'true' || 
                               (options && options.rubric === 'on');
        
        if (isRubricEnabled && evidenceSnippets.length > 0) {
          try {
            // Load rubrics configuration
            const rubricsData = JSON.parse(await fs.readFile('./data/rubrics.json', 'utf8'));
            
            // Detect section from call types
            const sectionCode = answeredInCalls.length > 0 ? 
              answeredInCalls[0].toLowerCase() : 'discovery';
            
            // Select appropriate rubric
            const rubric = selectActiveRubric(questionData.code, sectionCode, rubricsData);
            
            // Grade with rubric
            const rubricResult = gradeWithRubric({
              question: questionData,
              intent: intentUsed,
              subQs: questionData.sub_questions || [],
              evidenceSnippets: evidenceSnippets,
              answeredStatus: answeredStatus,
              rubric: rubric
            });
            
            rubricGrade = rubricResult.rubric_grade;
            breakdown = rubricResult.breakdown;
            
            // Apply confidence mapping
            const rubricConfidence = gradeToConfidence(rubricGrade);
            
            const isRubricStrict = process.env.RUBRIC_STRICT === 'true' || 
                                  (options && options.rubricStrict === 'true');
            
            if (isRubricStrict) {
              confidence = rubricConfidence;
              scoringMode = 'rubric';
            } else {
              // Hybrid: average baseline and rubric
              confidence = (confidenceBaseline + rubricConfidence) * 0.5;
              scoringMode = 'hybrid';
            }
            
          } catch (rubricError) {
            console.warn(`⚠ Rubric processing failed for ${questionData.code}:`, rubricError.message);
            // Continue with baseline confidence - non-breaking
          }
        }
        
        // Build result with additive fields (no breaking changes)
        const result = {
          code: questionData.code,
          question: questionData.question,
          answer,
          evidence_snippets: evidenceSnippets,
          confidence: Math.round(confidence * 1000) / 1000,
          // Existing semantic fields
          answered_status: answeredStatus,
          answered_in_calls: answeredInCalls,
          intent_used: intentUsed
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
        
      } catch (questionError) {
        console.warn(`⚠ Error processing question ${questionData.code}:`, questionError.message);
        
        // Fallback result
        results.push({
          code: questionData.code,
          question: questionData.question,
          answer: null,
          evidence_snippets: [],
          confidence: 0.0,
          answered_status: 'not_answered',
          answered_in_calls: [],
          intent_used: questionData.intent ? questionData.intent.split('(')[0].trim() : null
        });
      }
    }
    
    // Add remaining questions as not_answered
    const processedCodes = new Set(results.map(r => r.code));
    for (const [code, questionData] of Object.entries(questionsByCode)) {
      if (!processedCodes.has(code)) {
        results.push({
          code,
          question: questionData.question,
          answer: null,
          evidence_snippets: [],
          confidence: 0.0,
          answered_status: 'not_answered',
          answered_in_calls: [],
          intent_used: questionData.intent ? questionData.intent.split('(')[0].trim() : null
        });
      }
    }
    
    const foundAnswers = results.filter(r => r.answer !== null).length;
    console.log(`✓ Semantic LLM extraction completed: ${foundAnswers}/${results.length} questions answered`);
    console.log(`📊 Status breakdown: ${results.filter(r => r.answered_status === 'direct').length} direct, ${results.filter(r => r.answered_status === 'partial').length} partial, ${results.filter(r => r.answered_status === 'not_answered').length} not answered`);
    
    // Log telemetry
    console.log(`📊 Telemetry: { mode: "ai", total_questions: ${results.length}, ai_used: true, fallback_reason: null }`);
    
    return {
      used_ai: true,
      fallback_reason: null,
      results: results
    };
    
  } catch (error) {
    console.error('✗ Enhanced LLM extraction failed:', error.message);
    
    // Clear embedding cache on error
    embeddingCache.clear();
    
    // Determine specific fallback reason
    let fallbackReason = 'model_error';
    if (error.message.includes('quota') || error.message.includes('rate')) {
      fallbackReason = 'rate_limited';
    } else if (error.message.includes('timeout')) {
      fallbackReason = 'timeout';
    }
    
    console.log(`📊 Telemetry: { mode: "keyword", total_questions: ${Object.keys(questionsByCode).length}, ai_used: false, fallback_reason: "${fallbackReason}" }`);
    
    return {
      used_ai: false,
      fallback_reason: fallbackReason,
      results: []
    };
  }
}

/**
 * Clear embedding cache (useful for new sessions)
 */
export function clearEmbeddingCache() {
  embeddingCache.clear();
  console.log('🗑 Embedding cache cleared');
}