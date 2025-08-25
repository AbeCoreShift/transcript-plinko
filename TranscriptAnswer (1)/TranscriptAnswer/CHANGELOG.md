# Changelog

All notable changes to the Transcript → Answers (Plinko-style) project will be documented in this file.

## [2.0.0] - 2025-01-13

### Major Changes - Assistant/Responses-Based Semantic Reasoning

#### ✨ Added
- **Structured JSON Schema Outputs**: OpenAI Chat Completions with deterministic response format
- **Enhanced Embeddings**: Upgraded to text-embedding-3-large for improved semantic understanding
- **Intent-Aware Filtering**: 0.25 threshold filtering to drop off-topic content snippets
- **Top-K Retrieval**: 6-8 chunk cosine similarity search for relevant evidence discovery
- **Advanced Confidence Scoring**: Three-component system (relevance 0.0-0.4, directness 0.0-0.3, specificity 0.0-0.3)
- **Classification Guardrails**: Specialized handling for AI mentions and measurement questions
- **Evidence Spans**: Grounded snippets with call IDs and timestamps for traceability
- **Cross-Call Reasoning**: Multi-transcript evidence aggregation and conflict resolution

#### 🔧 Enhanced
- **LLM Extractor** (`extractors/llm.mjs`): Complete rewrite using structured outputs instead of embeddings-only
- **Vector Search** (`nlp/vector.mjs`): Added intent-aware semantic query building and threshold filtering
- **OpenAI Provider** (`llm_providers/openai.mjs`): Structured JSON Schema enforcement with validation
- **Results Display** (`views/results.ejs`): Fixed object rendering issues, added proper evidence formatting
- **Semantic Processing**: 120-220 token chunks with sentence alignment and speaker attribution

#### 🐛 Fixed
- **UI Display Issues**: Resolved `[object Object]` rendering problems in results table
- **Evidence Snippets**: Proper handling of structured evidence objects with call metadata
- **Answer Formatting**: Type checking for string vs object responses in templates

#### 📊 Structured Output Schema
```json
{
  "answered_status": "direct|partial|not_answered",
  "answer": "string (≤2 sentences, grounded in evidence)",
  "evidence_spans": [
    {
      "call_id": "string",
      "timestamp": "string", 
      "snippet": "string (≤200 chars)"
    }
  ],
  "answered_in_calls": ["string"],
  "confidence": "number (0.0-1.0, 3 decimals)"
}
```

#### 🎯 Quality Improvements
- **Evidence Grounding**: No hallucinations, only transcript-based answers
- **Transparent Processing**: Visual extraction mode indicators and fallback alerts
- **Enhanced Reliability**: Comprehensive error handling and graceful degradation
- **Performance Optimization**: Session-level embedding cache and efficient chunking

---

## [1.0.0] - Previous Version

### Features
- Basic keyword extraction with confidence scoring
- OpenAI embeddings integration for semantic search
- Speaker filtering with configurable allowlists
- Web interface with file upload and text paste
- JSON export functionality
- Cross-call evidence aggregation

### Architecture
- Node.js 20 with Express.js 5.x
- EJS templating engine
- Multer for file uploads
- Modular extractor pattern
- 528 predefined diagnostic questions