import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { simpleExtractor } from './extractors/simple.mjs';
import { llmExtractor } from './extractors/llm.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 8000;
const HOST = '0.0.0.0';

// Configure multer for file uploads
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { 
    fileSize: 1024 * 1024, // 1MB per file limit
    files: 10 // Maximum 10 files
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'text/plain' || file.originalname.endsWith('.txt')) {
      cb(null, true);
    } else {
      cb(new Error(`Only .txt files are allowed. "${file.originalname}" is not a valid file type.`));
    }
  }
});

// Middleware
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Load questions data
let questionsByCode = {};
let questionsValid = false;

function loadQuestions() {
  try {
    const questionsPath = path.join(__dirname, 'data', 'questions_by_code.json');
    if (fs.existsSync(questionsPath)) {
      const data = fs.readFileSync(questionsPath, 'utf8');
      questionsByCode = JSON.parse(data);
      questionsValid = Object.keys(questionsByCode).length > 0;
      console.log(`✓ Loaded ${Object.keys(questionsByCode).length} questions`);
    } else {
      console.warn('⚠ Questions file not found. Run converter script first.');
    }
  } catch (error) {
    console.error('✗ Error loading questions:', error.message);
    questionsValid = false;
  }
}

// Load questions on startup
loadQuestions();

// Routes
app.get('/', (req, res) => {
  res.render('index', { 
    questionsValid,
    questionCount: Object.keys(questionsByCode).length 
  });
});

app.post('/extract', upload.array('transcript_files', 10), async (req, res) => {
  const startTime = Date.now();
  
  try {
    // Validate questions are loaded
    if (!questionsValid) {
      return res.status(400).json({
        error: 'Questions not loaded. Please run the CSV converter first.'
      });
    }

    // Extract transcript text and prepare for semantic processing
    let transcripts = [];
    let combinedTranscriptText = req.body.transcript_text || '';
    
    // Handle text input
    if (combinedTranscriptText.trim()) {
      transcripts.push(combinedTranscriptText.trim());
    }
    
    // Handle file uploads
    if (req.files && req.files.length > 0) {
      console.log(`📁 Processing ${req.files.length} uploaded files`);
      for (const file of req.files) {
        const fileContent = file.buffer.toString('utf8').trim();
        if (fileContent) {
          transcripts.push(fileContent);
          combinedTranscriptText += '\n\n' + `--- ${file.originalname} ---\n` + fileContent;
        }
      }
    }

    if (transcripts.length === 0) {
      return res.status(400).json({
        error: 'No transcript text provided'
      });
    }

    console.log(`📄 Processing ${transcripts.length} transcript(s) (${combinedTranscriptText.length} chars total)`);

    // Choose extractor and handle AI vs fallback
    const useLlm = req.body.use_llm === 'on';
    let extractorUsed = 'Simple';
    let fallbackReason = null;
    let answers;
    
    // Rubric configuration (feature flag support)
    const rubricOverride = req.body.rubric || req.query.rubric;
    const rubricStrictOverride = req.body.rubricStrict || req.query.rubricStrict;
    const extractorOptions = {
      rubric: rubricOverride,
      rubricStrict: rubricStrictOverride
    };
    
    if (useLlm) {
      console.log('🤖 Attempting enhanced LLM extractor with semantic understanding');
      const llmResult = await llmExtractor(transcripts, questionsByCode, extractorOptions);
      
      if (llmResult.used_ai) {
        extractorUsed = 'AI (semantic)';
        answers = llmResult.results;
        console.log('✓ Successfully used AI semantic extractor');
      } else {
        extractorUsed = 'Keywords (fallback)';
        fallbackReason = llmResult.fallback_reason;
        console.log(`🔄 Falling back to simple extractor, reason: ${fallbackReason}`);
        answers = await simpleExtractor(combinedTranscriptText, questionsByCode, extractorOptions);
        
        // Log telemetry for fallback
        console.log(`📊 Telemetry: { mode: "keyword", total_questions: ${answers.length}, ai_used: false, fallback_reason: "${fallbackReason}" }`);
      }
    } else {
      console.log('🔍 Using simple extractor (user choice)');
      extractorUsed = 'Keywords';
      answers = await simpleExtractor(combinedTranscriptText, questionsByCode, extractorOptions);
      
      // Log telemetry for keyword mode
      console.log(`📊 Telemetry: { mode: "keyword", total_questions: ${answers.length}, ai_used: false, fallback_reason: null }`);
    }
    
    const processingTime = Date.now() - startTime;
    console.log(`⏱ Processing completed in ${processingTime}ms`);

    // Return JSON if requested
    if (req.headers.accept?.includes('application/json')) {
      return res.json({ answers });
    }

    // Render results page
    res.render('results', {
      answers,
      transcriptLength: combinedTranscriptText.length,
      processingTime,
      extractorUsed,
      fallbackReason,
      filesCount: req.files ? req.files.length : 0,
      fileNames: req.files ? req.files.map(f => f.originalname) : [],
      transcriptCount: transcripts.length
    });

  } catch (error) {
    console.error('✗ Extraction error:', error);
    
    if (req.headers.accept?.includes('application/json')) {
      return res.status(500).json({
        error: 'Processing failed: ' + error.message
      });
    }
    
    res.status(500).render('index', {
      questionsValid,
      questionCount: Object.keys(questionsByCode).length,
      error: 'Processing failed: ' + error.message
    });
  }
});

app.get('/healthz', (req, res) => {
  res.json({
    ok: true,
    questionsLoaded: questionsValid,
    questionCount: Object.keys(questionsByCode).length,
    hasOpenAI: !!process.env.OPENAI_API_KEY
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'One or more files are too large (max 1MB per file)' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ error: 'Too many files uploaded (max 10 files)' });
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: 'Unexpected file field. Please use the correct upload form.' });
    }
  }
  
  if (err.message.includes('Only .txt files are allowed')) {
    return res.status(400).json({ error: err.message });
  }
  
  console.error('Server error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, HOST, () => {
  console.log(`🚀 Server running on http://${HOST}:${PORT}`);
  console.log(`📊 Questions loaded: ${questionsValid ? 'Yes' : 'No'}`);
  console.log(`🤖 OpenAI available: ${process.env.OPENAI_API_KEY ? 'Yes' : 'No'}`);
});
