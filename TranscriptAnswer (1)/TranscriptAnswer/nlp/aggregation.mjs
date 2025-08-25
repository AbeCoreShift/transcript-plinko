/**
 * Cross-call aggregation and deduplication logic
 * Handles merging evidence and answers across multiple calls
 */

/**
 * Call priority order (latest first)
 */
const CALL_PRIORITY = {
  'Onboarding': 3,
  'Sales': 2,
  'Discovery': 1
};

/**
 * Aggregate evidence across calls for a single question
 * @param {Array} evidenceSpans Array of evidence spans from different calls
 * @param {string} answeredStatus Overall answered status
 * @returns {Object} Aggregated result
 */
export function aggregateEvidence(evidenceSpans, answeredStatus) {
  if (!evidenceSpans || evidenceSpans.length === 0) {
    return {
      answered_in_calls: [],
      evidence_snippets: [],
      confidence: 0.0
    };
  }
  
  // Group evidence by call
  const evidenceByCall = {};
  evidenceSpans.forEach(span => {
    if (!evidenceByCall[span.call_id]) {
      evidenceByCall[span.call_id] = [];
    }
    evidenceByCall[span.call_id].push(span);
  });
  
  const answeredInCalls = Object.keys(evidenceByCall);
  
  // Select best evidence snippets (max 3)
  const bestEvidence = selectBestEvidence(evidenceSpans);
  
  return {
    answered_in_calls: answeredInCalls,
    evidence_snippets: bestEvidence.map(span => span.snippet),
    confidence: calculateAggregatedConfidence(evidenceSpans, answeredStatus)
  };
}

/**
 * Select best evidence spans considering call priority and quality
 * @param {Array} evidenceSpans 
 * @returns {Array} Best evidence spans (max 3)
 */
function selectBestEvidence(evidenceSpans) {
  // Sort by call priority (latest first) then by confidence/quality
  const sortedEvidence = evidenceSpans.sort((a, b) => {
    const priorityDiff = (CALL_PRIORITY[b.call_id] || 0) - (CALL_PRIORITY[a.call_id] || 0);
    if (priorityDiff !== 0) return priorityDiff;
    
    // If same call priority, prefer higher confidence or specificity
    return (b.quality_score || 0) - (a.quality_score || 0);
  });
  
  // Take top 3, ensuring diversity across calls if possible
  const selected = [];
  const usedCalls = new Set();
  
  // First pass: one from each call
  for (const span of sortedEvidence) {
    if (!usedCalls.has(span.call_id) && selected.length < 3) {
      selected.push(span);
      usedCalls.add(span.call_id);
    }
  }
  
  // Second pass: fill remaining slots with best remaining
  for (const span of sortedEvidence) {
    if (selected.length >= 3) break;
    if (!selected.includes(span)) {
      selected.push(span);
    }
  }
  
  return selected;
}

/**
 * Calculate aggregated confidence considering multiple sources
 * @param {Array} evidenceSpans 
 * @param {string} answeredStatus 
 * @returns {number} Confidence score (0.0-1.0)
 */
function calculateAggregatedConfidence(evidenceSpans, answeredStatus) {
  if (!evidenceSpans || evidenceSpans.length === 0) {
    return 0.0;
  }
  
  // Base confidence by answered status
  let baseConfidence = 0.0;
  switch (answeredStatus) {
    case 'direct':
      baseConfidence = 0.7;
      break;
    case 'partial':
      baseConfidence = 0.4;
      break;
    case 'not_answered':
      baseConfidence = 0.1;
      break;
  }
  
  // Boost for multiple calls confirming
  const uniqueCalls = new Set(evidenceSpans.map(span => span.call_id));
  const multiCallBoost = uniqueCalls.size > 1 ? 0.1 : 0.0;
  
  // Boost for high-quality evidence
  const avgQuality = evidenceSpans.reduce((sum, span) => sum + (span.quality_score || 0.5), 0) / evidenceSpans.length;
  const qualityBoost = (avgQuality - 0.5) * 0.2;
  
  // Combine and clamp
  const finalConfidence = Math.max(0.0, Math.min(1.0, baseConfidence + multiCallBoost + qualityBoost));
  
  return Math.round(finalConfidence * 1000) / 1000;
}

/**
 * Merge partial answers across calls into a coherent response
 * @param {Array} partialAnswers Array of {call_id, answer, confidence}
 * @returns {string} Merged answer
 */
export function mergePartialAnswers(partialAnswers) {
  if (!partialAnswers || partialAnswers.length === 0) {
    return null;
  }
  
  if (partialAnswers.length === 1) {
    return partialAnswers[0].answer;
  }
  
  // Sort by call priority (latest first)
  const sortedAnswers = partialAnswers.sort((a, b) => {
    return (CALL_PRIORITY[b.call_id] || 0) - (CALL_PRIORITY[a.call_id] || 0);
  });
  
  // Merge answers, avoiding redundancy
  const mergedParts = [];
  const usedConcepts = new Set();
  
  for (const answerData of sortedAnswers) {
    const answer = answerData.answer.trim();
    const concepts = extractKeyConcepts(answer);
    
    // Check if this answer adds new information
    const newConcepts = concepts.filter(concept => !usedConcepts.has(concept));
    
    if (newConcepts.length > 0 || mergedParts.length === 0) {
      mergedParts.push(answer);
      concepts.forEach(concept => usedConcepts.add(concept));
    }
  }
  
  // Join with appropriate connector
  if (mergedParts.length === 1) {
    return mergedParts[0];
  } else {
    return mergedParts.join(' Additionally, ');
  }
}

/**
 * Extract key concepts from an answer for deduplication
 * @param {string} answer 
 * @returns {Array} Array of key concepts
 */
function extractKeyConcepts(answer) {
  // Simple concept extraction based on meaningful words
  return answer
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length >= 5)
    .filter(word => !['currently', 'mentioned', 'stated', 'indicated', 'according'].includes(word));
}

/**
 * Resolve conflicts between answers from different calls
 * @param {Array} conflictingAnswers Array of {call_id, answer, confidence, evidence}
 * @returns {Object} Resolved answer with explanation
 */
export function resolveConflicts(conflictingAnswers) {
  if (!conflictingAnswers || conflictingAnswers.length <= 1) {
    return conflictingAnswers[0] || null;
  }
  
  // Sort by call priority (latest first) and confidence
  const sortedAnswers = conflictingAnswers.sort((a, b) => {
    const priorityDiff = (CALL_PRIORITY[b.call_id] || 0) - (CALL_PRIORITY[a.call_id] || 0);
    if (priorityDiff !== 0) return priorityDiff;
    return b.confidence - a.confidence;
  });
  
  const primary = sortedAnswers[0];
  const secondary = sortedAnswers[1];
  
  // If evidence strength clearly favors earlier call, use that
  if (secondary && secondary.confidence > primary.confidence + 0.2) {
    return {
      ...secondary,
      answer: `${secondary.answer} (Note: Earlier information differs from latest call)`
    };
  }
  
  // Otherwise, prefer latest with conflict note
  return {
    ...primary,
    answer: `${primary.answer} (Latest information; earlier calls provided different details)`
  };
}