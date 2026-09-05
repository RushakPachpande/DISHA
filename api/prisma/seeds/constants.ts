import type { QuestionType } from '../../src/generated/prisma/client.js';

export const PRODUCTION_SPECIALIZATIONS = [
  'Marketing + Artificial Intelligence',
  'HR + Artificial Intelligence',
  'Business Analytics + AI',
  'OSCM + Artificial Intelligence',
  'International Finance + AI',
  'Agri Business + AI',
  'AI Marketing',
  'Pharmaceutical Management',
  'Real Estate Marketing',
  'Financial Management',
  'Human Resource Management',
] as const;

export const PRODUCTION_GROUPS = Array.from({ length: 11 }, (_, index) => {
  const n = index + 1;
  const pad = String(n).padStart(2, '0');
  return {
    name: `Group ${n}`,
    code: `G${pad}`,
    fallbackCode: `GRP${pad}`,
  };
});

export const PRACTICE_QUIZ_NAME = 'Practice Quiz';

export const GHOST_PHONE = '9999999999';
export const GHOST_FIRST_NAME = 'Internal';
export const GHOST_LAST_NAME = 'Tester';
export const GHOST_FULL_NAME = 'Internal Tester';
export const GHOST_LOCAL_EMAIL = 'ghost@ibmr.internal';
export const GHOST_LOCAL_PASSWORD = 'Ghost@1234';
export const GHOST_COLLEGE_NAME = 'IBMR';

export const SAMPLE_QUESTIONS: {
  text: string;
  options: string[];
  correct: number | number[];
  type?: QuestionType;
}[] = [
  {
    text: 'Which of the following is a core function of marketing?',
    options: ['Recruitment', 'Market research', 'Payroll', 'Auditing'],
    correct: 1,
  },
  {
    text: 'SWOT analysis includes which pair of internal factors?',
    options: [
      'Strengths and Weaknesses',
      'Opportunities and Threats',
      'Price and Place',
      'Vision and Mission',
    ],
    correct: 0,
  },
  {
    text: 'Which statements about leadership are true? (Select all that apply)',
    options: [
      'Leadership can be situational',
      'Leaders never delegate',
      'Emotional intelligence matters',
      'Authority equals leadership',
    ],
    correct: [0, 2],
    type: 'multiple_mcq',
  },
  {
    text: 'GDP stands for:',
    options: [
      'Gross Domestic Product',
      'General Development Plan',
      'Global Debt Position',
      'Gross Departmental Profit',
    ],
    correct: 0,
  },
  {
    text: 'A break-even point is where:',
    options: [
      'Profit is maximized',
      'Total revenue equals total cost',
      'Fixed cost is zero',
      'Demand is infinite',
    ],
    correct: 1,
  },
  {
    text: 'Which of these are elements of the marketing mix? (Select all that apply)',
    options: ['Product', 'Price', 'Payroll', 'Promotion'],
    correct: [0, 1, 3],
    type: 'multiple_mcq',
  },
  {
    text: 'Maslow’s hierarchy places which need at the base?',
    options: ['Esteem', 'Self-actualization', 'Physiological', 'Belonging'],
    correct: 2,
  },
  {
    text: 'In operations, JIT stands for:',
    options: [
      'Just In Time',
      'Job In Transit',
      'Joint Inventory Track',
      'Junior Internal Transfer',
    ],
    correct: 0,
  },
  {
    text: 'Which financial statement shows assets and liabilities?',
    options: ['Income statement', 'Balance sheet', 'Cash budget', 'Sales forecast'],
    correct: 1,
  },
  {
    text: 'Porter’s Five Forces is used to analyse:',
    options: ['Employee morale', 'Industry competition', 'Tax compliance', 'Warehouse layout'],
    correct: 1,
  },
  {
    text: 'Which of these are typical HR functions? (Select all that apply)',
    options: ['Recruitment', 'Training', 'Hedging', 'Performance appraisal'],
    correct: [0, 1, 3],
    type: 'multiple_mcq',
  },
  {
    text: 'A KPI is best described as a:',
    options: ['Legal clause', 'Performance metric', 'Vendor contract', 'Warehouse bin'],
    correct: 1,
  },
];
