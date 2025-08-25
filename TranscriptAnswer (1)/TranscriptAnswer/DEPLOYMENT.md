# GitHub Deployment Guide

## Upload to GitHub Repository

To upload this project to https://github.com/AbeCoreShift/transcript-plinko:

### 1. Initialize Git Repository
```bash
git init
git add .
git commit -m "Initial commit: Assistant/Responses-based semantic reasoning system

- Implemented OpenAI Chat Completions with structured JSON Schema outputs
- Added text-embedding-3-large for enhanced semantic understanding  
- Built intent-aware threshold filtering (0.25) with top-K retrieval (6-8 chunks)
- Established structured confidence scoring: relevance (0.0-0.4), directness (0.0-0.3), specificity (0.0-0.3)
- Added classification guardrails for AI mentions and measurement questions
- Maintained speaker filtering and cross-call aggregation
- Fixed UI display issues for structured outputs
- Comprehensive AI-first approach with intelligent keyword fallback"
```

### 2. Connect to GitHub
```bash
git remote add origin https://github.com/AbeCoreShift/transcript-plinko.git
git branch -M main
git push -u origin main
```

### 3. Future Updates
For ongoing progress updates, use this format:
```bash
git add .
git commit -m "Feature: [Brief description]

- Specific change 1
- Specific change 2
- Technical details if needed"
git push
```

## Project Structure for GitHub

The repository includes:

### Core Application Files
- `index.mjs` - Main Express server
- `package.json` - Dependencies and scripts
- `package-lock.json` - Dependency lockfile

### Processing Engine
- `extractors/llm.mjs` - Assistant/Responses semantic reasoning
- `extractors/simple.mjs` - Keyword-based fallback
- `llm_providers/openai.mjs` - Structured outputs & embeddings
- `nlp/vector.mjs` - Semantic search and chunking
- `nlp/aggregation.mjs` - Cross-call evidence merging

### Data & Configuration
- `data/questions_by_code.json` - 528 diagnostic questions (flat lookup)
- `data/questions_nested.json` - Hierarchical question structure
- `data/speaker_allowlist.json` - Speaker filtering configuration
- `.env.example` - Environment template

### User Interface
- `views/index.ejs` - Upload form and input interface
- `views/results.ejs` - Results table with filtering and export
- `public/` - Static assets (CSS, JS, images)

### Documentation
- `README.md` - Comprehensive project documentation
- `replit.md` - Technical architecture and user preferences
- `.gitignore` - Git exclusion patterns

## Environment Setup for Contributors

1. **Clone the repository**:
   ```bash
   git clone https://github.com/AbeCoreShift/transcript-plinko.git
   cd transcript-plinko
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure environment** (optional):
   ```bash
   cp .env.example .env
   # Add OPENAI_API_KEY for semantic analysis features
   ```

4. **Start development server**:
   ```bash
   npm run dev  # With hot reload
   # or
   npm start    # Production mode
   ```

## Commit Message Conventions

Use these prefixes for clear commit history:

- `Feature:` - New functionality
- `Fix:` - Bug fixes
- `Enhancement:` - Improvements to existing features
- `Refactor:` - Code restructuring without functional changes
- `Docs:` - Documentation updates
- `Config:` - Configuration or dependency changes

Example:
```
Feature: Add intent-aware semantic filtering

- Implemented 0.25 threshold for off-topic snippet removal
- Added top-K retrieval (6-8 chunks) with cosine similarity
- Enhanced question intent processing for better context
```