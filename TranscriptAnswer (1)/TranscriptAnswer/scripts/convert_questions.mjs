#!/usr/bin/env node

/**
 * CSV to JSON converter for diagnostic questions
 * Converts the diagnostic framework CSV into the required JSON formats
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Parse CSV content into rows
 * @param {string} csvContent 
 * @returns {Array} Array of row objects
 */
function parseCSV(csvContent) {
  const lines = csvContent.split('\n').map(line => line.trim()).filter(line => line);
  if (lines.length === 0) return [];
  
  // Parse header
  const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
  console.log('CSV headers:', headers);
  
  const rows = [];
  
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    
    // Simple CSV parsing (assumes no commas in quoted fields for this dataset)
    const values = line.split(',').map(v => v.trim().replace(/"/g, ''));
    
    if (values.length >= headers.length) {
      const row = {};
      headers.forEach((header, index) => {
        row[header] = values[index] || '';
      });
      rows.push(row);
    }
  }
  
  return rows;
}

/**
 * Parse percentage string to number
 * @param {string} percentStr 
 * @returns {number|null}
 */
function parsePercentage(percentStr) {
  if (!percentStr || percentStr === '') return null;
  const match = percentStr.match(/(\d+\.?\d*)%?/);
  return match ? parseFloat(match[1]) : null;
}

/**
 * Parse sub-questions string into array
 * @param {string} subQuestionsStr 
 * @returns {string[]}
 */
function parseSubQuestions(subQuestionsStr) {
  if (!subQuestionsStr || subQuestionsStr === '') return [];
  
  // Split on common delimiters
  return subQuestionsStr
    .split(/[;|•\n]/)
    .map(q => q.trim())
    .filter(q => q.length > 0);
}

/**
 * Convert CSV rows to flat questions by code format
 * @param {Array} rows 
 * @returns {Object}
 */
function createQuestionsByCode(rows) {
  const questionsByCode = {};
  
  for (const row of rows) {
    // Map CSV columns to our schema
    const code = row['Question Code'] || row['Code'] || '';
    if (!code) continue;
    
    const pillar = row['Pillar'] || '';
    const subPillar = row['Sub Pillar'] || row['Sub-Pillar'] || '';
    const sectionCode = row['Section Code'] || '';
    const section = row['Section'] || '';
    const question = row['Question'] || '';
    const intent = row['Intent of question'] || row['Intent'] || null;
    const subQuestions = parseSubQuestions(row['Sub-questions'] || row['Sub Questions'] || '');
    const weightPercent = parsePercentage(row['Percentage'] || row['Weight'] || '');
    
    questionsByCode[code] = {
      pillar: pillar.trim(),
      sub_pillar: subPillar.trim(),
      section_code: sectionCode.trim(),
      section: section.trim(),
      question: question.trim(),
      intent: intent ? intent.trim() : null,
      sub_questions: subQuestions,
      weight_percent: weightPercent
    };
  }
  
  return questionsByCode;
}

/**
 * Convert CSV rows to nested hierarchical format
 * @param {Array} rows 
 * @returns {Object}
 */
function createNestedQuestions(rows) {
  const pillarsMap = new Map();
  
  for (const row of rows) {
    const code = row['Question Code'] || row['Code'] || '';
    if (!code) continue;
    
    const pillarName = row['Pillar'] || '';
    const subPillarName = row['Sub Pillar'] || row['Sub-Pillar'] || '';
    const sectionCode = row['Section Code'] || '';
    const sectionName = row['Section'] || '';
    const question = row['Question'] || '';
    const intent = row['Intent of question'] || row['Intent'] || null;
    const subQuestions = parseSubQuestions(row['Sub-questions'] || row['Sub Questions'] || '');
    const weightPercent = parsePercentage(row['Percentage'] || row['Weight'] || '');
    
    // Get or create pillar
    if (!pillarsMap.has(pillarName)) {
      pillarsMap.set(pillarName, {
        name: pillarName,
        sub_pillars: new Map()
      });
    }
    const pillar = pillarsMap.get(pillarName);
    
    // Get or create sub-pillar
    if (!pillar.sub_pillars.has(subPillarName)) {
      pillar.sub_pillars.set(subPillarName, {
        name: subPillarName,
        sections: new Map()
      });
    }
    const subPillar = pillar.sub_pillars.get(subPillarName);
    
    // Get or create section
    if (!subPillar.sections.has(sectionCode)) {
      subPillar.sections.set(sectionCode, {
        code: sectionCode,
        name: sectionName,
        questions: []
      });
    }
    const section = subPillar.sections.get(sectionCode);
    
    // Add question
    section.questions.push({
      code,
      text: question,
      intent: intent,
      sub_questions: subQuestions,
      weight_percent: weightPercent
    });
  }
  
  // Convert Maps to Arrays
  const result = {
    pillars: Array.from(pillarsMap.values()).map(pillar => ({
      ...pillar,
      sub_pillars: Array.from(pillar.sub_pillars.values()).map(subPillar => ({
        ...subPillar,
        sections: Array.from(subPillar.sections.values())
      }))
    }))
  };
  
  return result;
}

/**
 * Main conversion function
 * @param {string} csvPath 
 */
async function convertQuestions(csvPath) {
  try {
    console.log(`📄 Reading CSV file: ${csvPath}`);
    
    if (!fs.existsSync(csvPath)) {
      throw new Error(`CSV file not found: ${csvPath}`);
    }
    
    const csvContent = fs.readFileSync(csvPath, 'utf8');
    const rows = parseCSV(csvContent);
    
    console.log(`📊 Parsed ${rows.length} rows from CSV`);
    
    if (rows.length === 0) {
      throw new Error('No data rows found in CSV');
    }
    
    // Create output directory
    const dataDir = path.join(__dirname, '..', 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    
    // Generate flat questions by code
    const questionsByCode = createQuestionsByCode(rows);
    const flatPath = path.join(dataDir, 'questions_by_code.json');
    fs.writeFileSync(flatPath, JSON.stringify(questionsByCode, null, 2));
    console.log(`✓ Created ${flatPath} with ${Object.keys(questionsByCode).length} questions`);
    
    // Generate nested hierarchical structure
    const nestedQuestions = createNestedQuestions(rows);
    const nestedPath = path.join(dataDir, 'questions_nested.json');
    fs.writeFileSync(nestedPath, JSON.stringify(nestedQuestions, null, 2));
    
    const sectionCount = nestedQuestions.pillars
      .flatMap(p => p.sub_pillars)
      .flatMap(sp => sp.sections)
      .length;
    
    console.log(`✓ Created ${nestedPath} with ${nestedQuestions.pillars.length} pillars, ${sectionCount} sections`);
    
    // Summary
    console.log('\n📋 Conversion Summary:');
    console.log(`   • Input: ${rows.length} CSV rows`);
    console.log(`   • Output: ${Object.keys(questionsByCode).length} questions`);
    console.log(`   • Pillars: ${nestedQuestions.pillars.length}`);
    console.log(`   • Sections: ${sectionCount}`);
    
    // Check for missing question codes
    const missingCodes = rows.filter(row => !row['Question Code'] && !row['Code']);
    if (missingCodes.length > 0) {
      console.warn(`⚠ Found ${missingCodes.length} rows without question codes`);
    }
    
  } catch (error) {
    console.error('✗ Conversion failed:', error.message);
    process.exit(1);
  }
}

// CLI usage
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('Usage: node convert_questions.mjs <csv_file_path>');
  console.log('Example: node convert_questions.mjs "./Diagnostic Framework Scoring - Section Questions (1).csv"');
  process.exit(1);
}

const csvPath = args[0];
convertQuestions(csvPath);
