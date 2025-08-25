# Rubric Integration Testing Guide

## Feature Flag Testing

### Environment Variables (Default: Disabled)
```bash
RUBRIC_ENABLED=false    # Default: rubric system dormant
RUBRIC_STRICT=false     # Default: hybrid averaging 
RUBRIC_ON_FALLBACK=false # Default: rubric only on AI mode
```

### Request-Time Overrides
- `?rubric=on` - Enable rubric for this request
- `?rubric=off` - Disable rubric for this request
- `?rubricStrict=true` - Use rubric-only scoring
- `?rubricStrict=false` - Use hybrid averaging

## Testing Acceptance Criteria

### 1. Default Behavior (RUBRIC_ENABLED=false)
- Output should be byte-for-byte identical to prior behavior
- No rubric fields in JSON output
- Banner shows "Scoring: Baseline"

### 2. Rubric Enabled (RUBRIC_ENABLED=true)
Should add these fields to JSON:
```json
{
  "confidence_baseline": 0.450,
  "rubric_grade": 75,
  "confidence": 0.675,
  "breakdown": {
    "directness": true,
    "specificity": true,
    "evidence_strength": false,
    "repeatability": false,
    "disqualifiers": []
  },
  "scoring_mode": "hybrid"
}
```

### 3. Hybrid vs Strict Modes
- **Hybrid (RUBRIC_STRICT=false)**: `confidence = (baseline + rubric_mapped) * 0.5`
- **Strict (RUBRIC_STRICT=true)**: `confidence = rubric_mapped`, `scoring_mode = "rubric"`

### 4. UI Indicators
- Banner shows: "Scoring: Baseline | Rubric+Baseline | Rubric Only"
- Confidence cell shows rubric grade badge when available
- Tooltip shows criteria breakdown

### 5. Rollback Plan
Set `RUBRIC_ENABLED=false` or add `?rubric=off` to instantly return to baseline behavior.

## Test Scenarios

### Test 1: Baseline Unchanged
```bash
curl -X POST http://localhost:8000/extract \
  -F "use_llm=on" \
  -F "transcripts=Test transcript content"
```
Should return original confidence scoring without rubric fields.

### Test 2: Rubric Enabled
```bash
curl -X POST "http://localhost:8000/extract?rubric=on" \
  -F "use_llm=on" \
  -F "transcripts=Test transcript content"
```
Should return with rubric_grade, breakdown, and scoring_mode fields.

### Test 3: Strict Mode
```bash
curl -X POST "http://localhost:8000/extract?rubric=on&rubricStrict=true" \
  -F "use_llm=on" \
  -F "transcripts=Test transcript content"
```
Should return with scoring_mode="rubric" and confidence=rubric_mapped.

## Validation Checklist

- [ ] Default behavior unchanged (RUBRIC_ENABLED=false)
- [ ] Rubric fields added when enabled (additive, non-breaking)
- [ ] Request-time toggle works (?rubric=on/off)
- [ ] Hybrid averaging works correctly
- [ ] Strict mode replaces confidence correctly
- [ ] UI banners show correct scoring mode
- [ ] Rubric badges appear in confidence column
- [ ] Fallback extractor respects RUBRIC_ON_FALLBACK
- [ ] Instant rollback works (set RUBRIC_ENABLED=false)
- [ ] No errors when rubrics.json missing or malformed