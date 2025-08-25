# Overview

This is a Node.js Express application that processes call transcripts to extract answers for predefined diagnostic questions using advanced semantic understanding and cross-call reasoning. The application features dual extraction methods - enhanced keyword matching with graded confidence scoring and AI-powered semantic analysis using OpenAI's GPT-4o with embeddings for context understanding. The system processes multiple transcripts simultaneously, identifies call types (Discovery/Sales/Onboarding), and aggregates evidence across calls to provide comprehensive answers with intent-aware analysis. Users can input transcripts through text paste or multiple file uploads, and the system generates results with semantic confidence scores, cross-call evidence tracking, and JSON export capabilities.

# User Preferences

Preferred communication style: Simple, everyday language.

## Recent Changes (January 2025)
- **January 13, 2025**: Upgraded to Assistant/Responses-based semantic reasoning with structured outputs
- **GitHub Integration**: User requested uploading project to https://github.com/AbeCoreShift/transcript-plinko with ongoing updates
- **UI Fixes**: Resolved [object Object] display issues in results table for structured outputs
- **Documentation**: Created comprehensive GitHub upload documentation (UPLOAD_TO_GITHUB.md)
- **Repository Status**: Project ready for public GitHub repository upload
- **Rubric Integration**: Added non-destructive rubric scoring system with feature flags (RUBRIC_ENABLED=false by default)

# System Architecture

## Application Framework
- **Runtime**: Node.js 20 with ES Modules enabled
- **Web Framework**: Express.js 5.x with EJS templating engine
- **Architecture Pattern**: MVC with modular extractor pattern for processing logic

## Processing Pipeline
- **Dual Extraction Strategy**: Pluggable architecture supporting both keyword-based and semantic AI-powered extraction methods
- **Simple Extractor** (`extractors/simple.mjs`): Graded confidence scoring (0.00-0.60) with intent-aware keyword extraction, proximity matching, quality signals, negation detection, and speaker filtering
- **Enhanced LLM Extractor** (`extractors/llm.mjs`): Assistant/Responses-based semantic reasoning with structured outputs, text-embedding-3-large embeddings, intent-aware threshold filtering (6-8 top-K retrieval), and speaker filtering
- **Semantic Search** (`nlp/vector.mjs`): Text chunking (120-220 tokens, sentence-aligned), embedding generation with text-embedding-3-large, cosine similarity search with intent threshold filtering, and semantic query building
- **Cross-Call Aggregation** (`nlp/aggregation.mjs`): Evidence merging, conflict resolution, and multi-call confidence scoring
- **Speaker Filtering** (`data/speaker_allowlist.json`): Configurable allowlist system to limit evidence to interviewee speakers only, excluding vendor/sales personnel
- **Provider Architecture**: OpenAI Chat Completions with structured JSON Schema outputs, GPT-4o reasoning over question+intent+evidence, and deterministic response format validation

## Data Management
- **Question Schema**: Flat dictionary structure keyed by question codes for O(1) lookup performance
- **Hierarchical Reference**: Nested JSON structure for organizational context and navigation
- **File Processing**: Multer integration for .txt file uploads with memory storage
- **Results Format**: Structured output with confidence scores, evidence snippets, and metadata

## Input/Output Design
- **Input Methods**: Direct text paste and multiple file upload (.txt format, up to 10 files) with automatic call type detection
- **Output Formats**: Web interface with tabular results and downloadable JSON export including semantic metadata
- **Evidence Tracking**: Cross-call evidence aggregation with call type identification (Discovery/Sales/Onboarding) and timestamp tracking
- **Semantic Understanding**: Embeddings-based semantic search for relevant content discovery across all transcript chunks
- **Intent-Aware Processing**: Both extractors use question intent and sub-questions for context-aware analysis
- **Enhanced Output Fields**: `answered_status` (direct/partial/not_answered), `answered_in_calls`, `intent_used`, `evidence_spans` with grounded snippets, and structured confidence scoring (0.0-1.0) based on evidence relevance, directness, and specificity

## Error Handling & Resilience
- **AI-First Approach**: System prioritizes semantic LLM extraction when API key is available
- **Intelligent Fallback**: Automatic fallback to keyword extraction with specific reason tracking (no_api_key, rate_limited, timeout, model_error, zero_evidence_after_filters)
- **Transparent User Feedback**: Visual banners show "AI (semantic)" vs "Keywords (fallback)" with detailed fallback alerts
- **Comprehensive Telemetry**: Structured logging for extraction mode, question counts, AI usage, and fallback reasons
- **Environment Configuration**: OpenAI API key detection with fail-fast behavior for missing credentials
- **Large Dataset Optimization**: Efficient processing algorithms for handling 6000+ questions with speaker filtering

## Development Infrastructure
- **Hot Reload**: Nodemon integration for development workflow
- **Port Configuration**: Default port 8000 with 0.0.0.0 host binding for container compatibility
- **Static Assets**: Public directory structure for future frontend enhancements

# External Dependencies

## Core Runtime Dependencies
- **Express.js 5.1.0**: Web application framework and routing
- **EJS 3.1.10**: Server-side templating engine
- **Multer 2.0.2**: Multipart form data handling for file uploads
- **Nodemon 3.1.10**: Development server with auto-restart capabilities

## AI Integration
- **OpenAI SDK 5.12.2**: Official client library for GPT-4o API integration
- **Environment Variables**: OPENAI_API_KEY for authentication (optional)

## File Processing
- **Built-in Node.js Modules**: File system operations and text processing
- **Memory Storage**: In-memory file handling for uploaded transcripts

## Development Tools
- **ES Modules**: Native JavaScript module system
- **JSON Data Files**: Static question datasets loaded at runtime
- **CSV Conversion**: Optional converter script for question data migration