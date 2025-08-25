/**
 * OpenAI provider for LLM-based transcript analysis
 */

import OpenAI from 'openai';

class OpenAIProvider {
  constructor() {
    this.client = null;
    this.initialized = false;
  }

  /**
   * Initialize OpenAI client
   */
  init() {
    if (this.initialized) return;
    
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY environment variable is required');
    }
    
    this.client = new OpenAI({ apiKey });
    this.initialized = true;
    console.log('✓ OpenAI provider initialized');
  }

  /**
   * Generate embeddings for text chunks
   * @param {Array} textChunks Array of text strings
   * @returns {Promise<Array>} Array of embedding vectors
   */
  async generateEmbeddings(textChunks) {
    if (!this.initialized) {
      this.init();
    }

    try {
      console.log(`🧠 Generating embeddings for ${textChunks.length} chunks...`);
      
      const response = await this.client.embeddings.create({
        model: "text-embedding-3-large",
        input: textChunks,
        encoding_format: "float"
      });

      console.log(`✓ Generated ${response.data.length} embeddings`);
      return response.data.map(item => item.embedding);
      
    } catch (error) {
      if (error.code === 'insufficient_quota') {
        throw new Error('OpenAI API quota exceeded. Please check your billing.');
      } else if (error.code === 'invalid_api_key') {
        throw new Error('Invalid OpenAI API key provided.');
      } else {
        throw new Error(`OpenAI API error: ${error.message}`);
      }
    }
  }

  /**
   * Analyze evidence chunks using structured reasoning with OpenAI Chat Completions
   * @param {Object} questionData Question with intent and sub-questions
   * @param {Array} evidenceChunks Top-K evidence chunks from semantic search
   * @returns {Promise<Object>} Structured analysis result
   */
  async analyzeQuestionWithEvidence(questionData, evidenceChunks) {
    if (!this.initialized) {
      this.init();
    }

    try {
      // Build structured prompt with question context and evidence
      const prompt = this.buildStructuredPrompt(questionData, evidenceChunks);
      
      // Define JSON schema for structured output
      const responseSchema = {
        type: "object",
        properties: {
          answered_status: {
            type: "string",
            enum: ["direct", "partial", "not_answered"],
            description: "Classification of evidence quality"
          },
          answer: {
            type: "string",
            maxLength: 300,
            description: "Concise answer grounded in evidence (≤2 sentences)"
          },
          evidence_spans: {
            type: "array",
            maxItems: 3,
            items: {
              type: "object",
              properties: {
                call_id: { type: "string" },
                timestamp: { type: "string" },
                snippet: { type: "string", maxLength: 200 }
              },
              required: ["call_id", "snippet"]
            },
            description: "Supporting evidence from transcripts"
          },
          answered_in_calls: {
            type: "array",
            items: { type: "string" },
            description: "Call IDs containing evidence"
          },
          confidence: {
            type: "number",
            minimum: 0.0,
            maximum: 1.0,
            description: "Confidence score based on evidence quality and relevance"
          }
        },
        required: ["answered_status", "answer", "evidence_spans", "answered_in_calls", "confidence"],
        additionalProperties: false
      };

      const response = await this.client.chat.completions.create({
        model: "gpt-4o", // the newest OpenAI model is "gpt-4o" which was released May 13, 2024. do not change this unless explicitly requested by the user
        messages: [
          {
            role: "system",
            content: "You map transcript evidence to diagnostic questions. Prioritize the intent. Use only provided snippets. If evidence is insufficient, return not_answered with low confidence. Score based on: evidence relevance (0.0-0.4), directness (0.0-0.3), specificity with numbers/dates/policies (0.0-0.3)."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        response_format: { 
          type: "json_schema",
          json_schema: {
            name: "question_analysis",
            schema: responseSchema
          }
        },
        temperature: 0.1,
        max_tokens: 800
      });

      const result = JSON.parse(response.choices[0].message.content);
      
      // Validate and ensure proper structure
      const structuredResult = {
        answered_status: result.answered_status || 'not_answered',
        answer: result.answer || '',
        evidence_spans: result.evidence_spans || [],
        answered_in_calls: result.answered_in_calls || [],
        confidence: Math.round((result.confidence || 0) * 1000) / 1000, // 3 decimal places
        intent_used: questionData.intent || '',
        used_ai: true
      };

      return structuredResult;
      
    } catch (error) {
      if (error.code === 'insufficient_quota') {
        throw new Error('OpenAI API quota exceeded. Please check your billing.');
      } else if (error.code === 'invalid_api_key') {
        throw new Error('Invalid OpenAI API key provided.');
      } else {
        throw new Error(`OpenAI API error: ${error.message}`);
      }
    }
  }

  /**
   * Build structured prompt for evidence analysis
   * @param {Object} questionData Question with intent and sub-questions
   * @param {Array} evidenceChunks Evidence chunks from semantic search
   * @returns {string} Formatted prompt
   */
  buildStructuredPrompt(questionData, evidenceChunks) {
    const { question, intent, sub_questions } = questionData;
    
    let prompt = `**QUESTION:** ${question}\n\n`;
    
    if (intent) {
      prompt += `**INTENT:** ${intent}\n\n`;
    }
    
    if (sub_questions && sub_questions.length > 0) {
      prompt += `**SUB-QUESTIONS:**\n${sub_questions.map(sq => `- ${sq}`).join('\n')}\n\n`;
    }
    
    prompt += `**EVIDENCE SNIPPETS:**\n`;
    
    if (evidenceChunks.length === 0) {
      prompt += `No relevant evidence found.\n\n`;
    } else {
      evidenceChunks.forEach((chunk, index) => {
        prompt += `[${index + 1}] Call: ${chunk.call_id}`;
        if (chunk.timestamp) {
          prompt += ` | Time: ${chunk.timestamp}`;
        }
        if (chunk.speaker_label) {
          prompt += ` | Speaker: ${chunk.speaker_label}`;
        }
        prompt += `\n"${chunk.text}"\n\n`;
      });
    }
    
    prompt += `**CLASSIFICATION GUIDELINES:**
- "direct": Clear, specific answer with metrics/policies/numbers
- "partial": Mentions AI/support but lacks specifics or details
- "not_answered": No relevant evidence or insufficient information

**SCORING RULES:**
- Evidence relevance to intent: 0.0-0.4
- Directness (addresses question purpose): 0.0-0.3  
- Specificity (numbers, %, $, dates, policies): 0.0-0.3
- Total confidence: sum of above (0.0-1.0)

**SPECIAL CASES:**
- AI mentions without support mechanisms → partial, confidence 0.35-0.55
- "How do you measure..." without metrics → not_answered/partial, confidence ≤0.30
- Clear policies/training/metrics → direct, confidence ≥0.65

Analyze the evidence and respond with structured JSON.`;

    return prompt;
  }

  /**
   * Analyze transcript using GPT-4o (legacy method for fallback)
   * @param {string} prompt - The analysis prompt
   * @returns {Promise<string>} - The AI response
   */
  async analyzeTranscript(prompt) {
    if (!this.initialized) {
      this.init();
    }

    try {
      console.log('🤖 Calling OpenAI API...');
      
      const response = await this.client.chat.completions.create({
        // the newest OpenAI model is "gpt-4o" which was released May 13, 2024. do not change this unless explicitly requested by the user
        model: "gpt-4o",
        messages: [
          {
            role: "system",
            content: "You are a business analyst expert at extracting structured insights from call transcripts. Always respond with valid JSON."
          },
          {
            role: "user", 
            content: prompt
          }
        ],
        response_format: { type: "json_object" },
        temperature: 0.1,
        max_tokens: 4000
      });

      const content = response.choices[0].message.content;
      console.log(`✓ OpenAI response received (${content.length} chars)`);
      
      return content;
      
    } catch (error) {
      if (error.code === 'insufficient_quota') {
        throw new Error('OpenAI API quota exceeded. Please check your billing.');
      } else if (error.code === 'invalid_api_key') {
        throw new Error('Invalid OpenAI API key provided.');
      } else {
        throw new Error(`OpenAI API error: ${error.message}`);
      }
    }
  }

  /**
   * Test the connection to OpenAI
   * @returns {Promise<boolean>} - True if connection is successful
   */
  async testConnection() {
    try {
      if (!this.initialized) {
        this.init();
      }
      
      await this.client.chat.completions.create({
        model: "gpt-4o",
        messages: [{ role: "user", content: "Test connection" }],
        max_tokens: 5
      });
      
      return true;
    } catch (error) {
      console.warn('OpenAI connection test failed:', error.message);
      return false;
    }
  }
}

// Export singleton instance
export const openaiProvider = new OpenAIProvider();
