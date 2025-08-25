# Transcript → Answers (Plinko-style)

A Node.js Express application that processes call transcripts using **Assistant/Responses-based semantic reasoning** with OpenAI's structured outputs to extract answers for 528 predefined diagnostic questions. Features AI-first architecture with intelligent fallback, speaker filtering, and comprehensive evidence tracking.

## 🚀 Key Features

### **Assistant/Responses-Based Semantic Reasoning**
- **Primary**: OpenAI Chat Completions API with structured JSON Schema outputs
- **Model**: GPT-4o for reasoning over question + intent + sub-questions + evidence
- **Embeddings**: text-embedding-3-large for enhanced semantic understanding
- **Structured Output**: Deterministic response format with validation

### **Advanced Processing Pipeline**
- **Text Chunking**: 120-220 tokens, sentence-aligned with speaker attribution
- **Top-K Retrieval**: 6-8 chunks with cosine similarity search
- **Intent-Aware Filtering**: 0.25 threshold to drop off-topic snippets
- **Cross-Call Aggregation**: Evidence merging with conflict resolution

### **Intelligent Architecture**
- **AI-First Approach**: Prioritizes semantic analysis when OpenAI API available
- **Smart Fallback**: Automatic keyword extraction with detailed reason tracking
- **Speaker Filtering**: Configurable allowlist for interviewee-only evidence
- **Visual Indicators**: Clear extraction mode display ("AI semantic" vs "Keywords fallback")

### **Structured Confidence Scoring**
- **Evidence Relevance**: 0.0-0.4 (matches question intent)
- **Directness**: 0.0-0.3 (addresses question purpose)
- **Specificity**: 0.0-0.3 (numbers, %, $, dates, policies)
- **Total Confidence**: 0.0-1.0 (sum of above components)

## Quick Start

### 1. Installation
```bash
npm install
