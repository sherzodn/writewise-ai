import type { WritingPromptContent } from "./schema";

const FULL_T2 =
  "Give reasons for your answer and include any relevant examples from your own knowledge or experience. Write at least 250 words.";
const PRACTICE =
  "Write an introduction and ONE well-developed body paragraph (about 150–200 words). State your position clearly and support your main idea with explanation and a relevant example.";

export const WRITING_PROMPTS: WritingPromptContent[] = [
  {
    id: "wp-diag-t2-01",
    taskType: "TASK2",
    questionType: "opinion",
    prompt:
      "Some people believe that the best way to reduce traffic congestion in cities is to make public transport free for everyone. To what extent do you agree or disagree?",
    instructions: FULL_T2,
    minWords: 250,
    timeMinutes: 40,
    isDiagnostic: true,
  },
  {
    id: "wp-prac-t2-01",
    taskType: "TASK2",
    questionType: "discussion",
    prompt:
      "Some people think that university education should be free for all students, while others believe that students should pay for their own studies. Discuss both views and give your own opinion.",
    instructions: PRACTICE,
    minWords: 150,
    timeMinutes: 25,
    isDiagnostic: false,
  },
  {
    id: "wp-prac-t2-02",
    taskType: "TASK2",
    questionType: "problem_solution",
    prompt:
      "In many countries, the number of people who are overweight is increasing. What are the main causes of this problem, and what measures could be taken to solve it?",
    instructions: PRACTICE,
    minWords: 150,
    timeMinutes: 25,
    isDiagnostic: false,
  },
  {
    id: "wp-prac-t2-03",
    taskType: "TASK2",
    questionType: "advantages_disadvantages",
    prompt:
      "More and more people are choosing to work from home instead of going to an office. Do the advantages of this trend outweigh the disadvantages?",
    instructions: PRACTICE,
    minWords: 150,
    timeMinutes: 25,
    isDiagnostic: false,
  },
  {
    id: "wp-prac-t2-04",
    taskType: "TASK2",
    questionType: "two_part",
    prompt:
      "Many young people today spend several hours a day on social media. Why is this the case? Is this a positive or negative development?",
    instructions: PRACTICE,
    minWords: 150,
    timeMinutes: 25,
    isDiagnostic: false,
  },
];
