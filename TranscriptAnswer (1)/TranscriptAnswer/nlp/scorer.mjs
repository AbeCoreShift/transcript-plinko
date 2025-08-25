// Rubric-based scoring system for transcript analysis
// Pure functions with no side effects

/**
 * Select the most specific rubric for a question
 * @param {string} questionCode - Question identifier
 * @param {string} sectionCode - Section identifier (discovery, sales, onboarding)
 * @param {Object} rubricsJson - Loaded rubrics configuration
 * @returns {Object} Selected rubric configuration
 */
export function selectActiveRubric(questionCode, sectionCode, rubricsJson) {
  // Most specific wins: question > section > global
  if (rubricsJson.questions && rubricsJson.questions[questionCode]) {
    return {
      type: 'question',
      config: rubricsJson.questions[questionCode],
      fallback: rubricsJson.global
    };
  }
  
  if (sectionCode && rubricsJson.sections && rubricsJson.sections[sectionCode]) {
    return {
      type: 'section',
      config: rubricsJson.sections[sectionCode],
      fallback: rubricsJson.global
    };
  }
  
  return {
    type: 'global',
    config: rubricsJson.global,
    fallback: null
  };
}

/**
 * Grade evidence using rubric criteria
 * @param {Object} params - Grading parameters
 * @param {Object} params.question - Question object with text and intent
 * @param {string} params.intent - Question intent for context
 * @param {Array} params.subQs - Sub-questions for additional context
 * @param {Array} params.evidenceSnippets - Evidence snippets to evaluate
 * @param {string} params.answeredStatus - Current answered status
 * @param {Object} params.rubric - Selected rubric configuration
 * @returns {Object} Grading result with score and breakdown
 */
export function gradeWithRubric({ question, intent, subQs, evidenceSnippets, answeredStatus, rubric }) {
  if (!evidenceSnippets || evidenceSnippets.length === 0) {
    return {
      rubric_grade: 10,
      breakdown: {
        directness: false,
        specificity: false,
        evidence_strength: false,
        repeatability: false,
        disqualifiers: []
      },
      reasoning: "No evidence provided"
    };
  }

  // Combine all evidence text for analysis
  const combinedEvidence = evidenceSnippets.map(snippet => 
    typeof snippet === 'string' ? snippet : (snippet.text || snippet.snippet || '')
  ).join(' ').toLowerCase();

  const questionText = (question.question || question.text || '').toLowerCase();
  const intentText = (intent || '').toLowerCase();

  // Evaluate criteria
  const criteria = evaluateCriteria(combinedEvidence, questionText, intentText);
  
  // Check for disqualifiers and apply caps
  const disqualifiers = checkDisqualifiers(questionText, intentText, combinedEvidence, rubric.config || rubric.fallback);
  
  // Determine base grade from band matching
  const baseGrade = determineGradeFromBands(criteria, rubric);
  
  // Apply disqualifier caps
  const finalGrade = applyDisqualifierCaps(baseGrade, disqualifiers);

  return {
    rubric_grade: Math.max(10, Math.min(100, finalGrade)),
    breakdown: {
      ...criteria,
      disqualifiers: disqualifiers.map(d => d.type)
    },
    reasoning: `Base: ${baseGrade}, Caps applied: ${disqualifiers.length > 0 ? disqualifiers.map(d => d.type).join(', ') : 'none'}`
  };
}

/**
 * Convert rubric grade to confidence score
 * @param {number} rubricGrade - Grade from 10-100
 * @returns {number} Confidence score from 0.0-1.0
 */
export function gradeToConfidence(rubricGrade) {
  // Mapping: 10-100 grade to 0.0-1.0 confidence
  // Using a slightly curved mapping to avoid extreme values
  const normalized = Math.max(0, Math.min(100, rubricGrade));
  
  if (normalized >= 90) return 0.90 + (normalized - 90) * 0.01; // 90-100 -> 0.90-1.00
  if (normalized >= 80) return 0.75 + (normalized - 80) * 0.015; // 80-89 -> 0.75-0.90
  if (normalized >= 70) return 0.60 + (normalized - 70) * 0.015; // 70-79 -> 0.60-0.75
  if (normalized >= 60) return 0.45 + (normalized - 60) * 0.015; // 60-69 -> 0.45-0.60
  if (normalized >= 50) return 0.30 + (normalized - 50) * 0.015; // 50-59 -> 0.30-0.45
  if (normalized >= 40) return 0.20 + (normalized - 40) * 0.01; // 40-49 -> 0.20-0.30
  if (normalized >= 30) return 0.15 + (normalized - 30) * 0.005; // 30-39 -> 0.15-0.20
  if (normalized >= 20) return 0.10 + (normalized - 20) * 0.005; // 20-29 -> 0.10-0.15
  
  return Math.max(0.05, normalized * 0.005); // 10-19 -> 0.05-0.10, minimum 0.05
}

// Helper functions

function evaluateCriteria(evidence, questionText, intentText) {
  const criteria = {
    directness: false,
    specificity: false,
    evidence_strength: false,
    repeatability: false
  };

  // Directness: Does evidence directly address the question?
  const questionKeywords = extractKeywords(questionText + ' ' + intentText);
  const evidenceWords = evidence.split(/\s+/);
  const keywordMatches = questionKeywords.filter(kw => evidence.includes(kw)).length;
  criteria.directness = keywordMatches >= Math.min(2, questionKeywords.length * 0.3);

  // Specificity: Contains concrete details
  const specificityPatterns = [
    /\d+%/, /\$\d+/, /\d+\s*(days?|weeks?|months?|years?)/, // Numbers with units
    /\d{1,3}(,\d{3})*/, // Large numbers with commas
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i, // Months
    /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/, // Dates
    /\b(daily|weekly|monthly|quarterly|annually)\b/i, // Frequencies
    /\b(policy|procedure|sla|kpi|metric)\b/i // Named processes
  ];
  criteria.specificity = specificityPatterns.some(pattern => pattern.test(evidence));

  // Evidence strength: Length and detail indicators
  const detailIndicators = [
    /\b(for example|such as|including|specifically|like)\b/i,
    /\b(because|since|due to|as a result)\b/i,
    /\b(we have|we use|we implement|we follow)\b/i
  ];
  criteria.evidence_strength = evidence.length > 100 && 
    (detailIndicators.some(pattern => pattern.test(evidence)) || evidenceWords.length > 50);

  // Repeatability: Process or systematic approach mentioned
  const processPatterns = [
    /\b(process|procedure|workflow|system|method|approach)\b/i,
    /\b(always|typically|usually|standard|consistent)\b/i,
    /\b(step|stage|phase|milestone)\b/i,
    /\b(template|framework|checklist)\b/i
  ];
  criteria.repeatability = processPatterns.some(pattern => pattern.test(evidence));

  return criteria;
}

function extractKeywords(text) {
  // Extract meaningful words, excluding common stop words
  const stopWords = new Set(['the', 'is', 'at', 'which', 'on', 'and', 'a', 'to', 'are', 'as', 'for', 'with', 'it', 'this', 'that', 'be', 'or', 'an', 'have', 'from', 'by', 'not', 'but', 'what', 'can', 'out', 'other', 'were', 'all', 'there', 'when', 'up', 'use', 'your', 'how', 'said', 'each', 'she', 'which', 'do', 'their', 'if', 'will', 'way', 'about', 'many', 'then', 'them', 'would', 'like', 'so', 'these', 'her', 'long', 'make', 'thing', 'see', 'him', 'two', 'more', 'has', 'go', 'my', 'no', 'man', 'down', 'little', 'only', 'old', 'any', 'may', 'say', 'get', 'here', 'over', 'think', 'also', 'back', 'after', 'first', 'well', 'year', 'work', 'such', 'me', 'new', 'want', 'because', 'good', 'give', 'us']);
  
  return text.toLowerCase()
    .match(/\b\w{3,}\b/g) // Words 3+ characters
    ?.filter(word => !stopWords.has(word))
    ?.slice(0, 10) || []; // Take first 10 meaningful words
}

function checkDisqualifiers(questionText, intentText, evidence, rubricConfig) {
  const disqualifiers = [];
  const globalDisqualifiers = rubricConfig.disqualifiers || {};

  for (const [type, config] of Object.entries(globalDisqualifiers)) {
    const patterns = config.patterns || [];
    const hasPattern = patterns.some(pattern => 
      questionText.includes(pattern.toLowerCase()) || intentText.includes(pattern.toLowerCase())
    );
    
    if (hasPattern) {
      // Check if evidence contains disqualifying content
      const hasDisqualifyingEvidence = checkEvidenceForDisqualifier(type, evidence);
      if (hasDisqualifyingEvidence) {
        disqualifiers.push({ type, cap: config.cap });
      }
    }
  }

  return disqualifiers;
}

function checkEvidenceForDisqualifier(type, evidence) {
  switch (type) {
    case 'measurement_without_metric':
      // Look for absence of metrics, KPIs, numbers
      const hasMetrics = /\b(kpi|metric|measure|track|score|rate|percentage|number|\d+%)\b/i.test(evidence);
      return !hasMetrics;
      
    case 'policy_without_details':
      // Look for absence of named policies or procedures
      const hasNamedPolicy = /\b(policy|procedure|document|handbook|guide|standard|requirement)\s+\w+/i.test(evidence);
      return !hasNamedPolicy;
      
    case 'ai_without_support':
      // Look for absence of training, support, or safeguards
      const hasSupport = /\b(training|support|guideline|review|oversight|monitor|safeguard)\b/i.test(evidence);
      return !hasSupport;
      
    case 'timeline_without_sla':
      // Look for absence of specific timeframes or SLAs
      const hasTimeline = /\b(\d+\s*(hour|day|week|month)|sla|deadline|within|by)\b/i.test(evidence);
      return !hasTimeline;
      
    default:
      return false;
  }
}

function determineGradeFromBands(criteria, rubric) {
  const bands = rubric.config?.bands || rubric.fallback?.bands || {};
  
  // Check bands from highest to lowest
  const bandRanges = [
    { range: '90-100', min: 90, max: 100 },
    { range: '80-89', min: 80, max: 89 },
    { range: '70-79', min: 70, max: 79 },
    { range: '60-69', min: 60, max: 69 },
    { range: '50-59', min: 50, max: 59 },
    { range: '40-49', min: 40, max: 49 },
    { range: '30-39', min: 30, max: 39 },
    { range: '20-29', min: 20, max: 29 },
    { range: '10-19', min: 10, max: 19 }
  ];

  for (const { range, min, max } of bandRanges) {
    const bandConfig = bands[range];
    if (!bandConfig) continue;

    const requiresAll = bandConfig.requires_all || [];
    const requiresAny = bandConfig.requires_any || [];

    // Check if all required criteria are met
    const allMet = requiresAll.length === 0 || requiresAll.every(criterion => criteria[criterion]);
    
    // Check if any of the "any" criteria are met (if specified)
    const anyMet = requiresAny.length === 0 || requiresAny.some(criterion => criteria[criterion]);

    if (allMet && anyMet) {
      // Return a score within the band range, biased toward the middle-high
      return Math.floor(min + (max - min) * 0.7);
    }
  }

  // Default to lowest band if no criteria met
  return 15;
}

function applyDisqualifierCaps(baseGrade, disqualifiers) {
  if (disqualifiers.length === 0) return baseGrade;
  
  // Apply the most restrictive cap
  const lowestCap = Math.min(...disqualifiers.map(d => d.cap));
  return Math.min(baseGrade, lowestCap);
}