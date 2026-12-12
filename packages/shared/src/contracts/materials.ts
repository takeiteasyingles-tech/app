import { z } from 'zod';
import { TestAnswer } from '../state';
import { NumParams, Ok } from './common';
import { AwardResult } from './game';
import { endpoint } from './http';

export const MaterialsParams = NumParams;

/** Answers keyed by question id; null clears one. `reset` (testRedo) clears answers and the done flag. */
export const TestAnswersBody = z.object({
  answers: z.record(z.string().max(40), TestAnswer.nullable()),
  reset: z.boolean().optional(),
});
export type TestAnswersBody = z.infer<typeof TestAnswersBody>;

/** `answers` here are merged over the saved ones before grading. */
export const TestSubmitBody = z.object({
  answers: z.record(z.string().max(40), TestAnswer.nullable()).optional(),
});
export type TestSubmitBody = z.infer<typeof TestSubmitBody>;

export const TestQuestionResult = z.object({
  questionId: z.string(),
  n: z.int().positive(),
  correct: z.boolean(),
  given: TestAnswer.nullable(),
  /** Right answer as shown on the result card ("CERTO"). */
  show: z.string(),
});
export type TestQuestionResult = z.infer<typeof TestQuestionResult>;

/** Typed answers are graded with acc.includes(norm(v)); passing awards test_pass once. */
export const TestResult = z.object({
  materials: z.int().positive(),
  score: z.int().min(0),
  total: z.int().positive(),
  passScore: z.int().min(0),
  passed: z.boolean(),
  results: z.array(TestQuestionResult),
  award: AwardResult.nullable(),
});
export type TestResult = z.infer<typeof TestResult>;

export const materialsApi = {
  testAnswers: endpoint({
    method: 'PUT',
    path: '/api/materials/:n/test/answers',
    access: 'user',
    params: MaterialsParams,
    body: TestAnswersBody,
    res: Ok,
    rateLimit: 'RL_API',
  }),
  testSubmit: endpoint({
    method: 'POST',
    path: '/api/materials/:n/test/submit',
    access: 'user',
    params: MaterialsParams,
    body: TestSubmitBody,
    res: TestResult,
    rateLimit: 'RL_API',
  }),
} as const;
