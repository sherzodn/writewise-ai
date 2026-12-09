import type { WritingPromptContent } from "./schema";

const FULL_T2 =
  "Give reasons for your answer and include any relevant examples from your own knowledge or experience. Write at least 250 words.";
const T1 =
  "Summarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words. You should spend about 20 minutes on this task.";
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
  // ───────────── Task 1 (Phase 3): the visual is rendered from `visual`, and the AI receives the same data ─────────────
  // Places and figures are fictional practice data.
  {
    id: "wp-t1-line-01",
    taskType: "TASK1",
    questionType: "line_graph",
    prompt: "The graph below shows the average number of daily commuter trips made by car, bus and bicycle in the city of Greenford between 2000 and 2020.",
    instructions: T1,
    minWords: 150,
    timeMinutes: 20,
    isDiagnostic: false,
    visual: {
      kind: "line",
      title: "Average daily commuter trips in Greenford, 2000–2020",
      unit: "thousand trips",
      xLabel: "Year",
      yLabel: "Trips per day (thousands)",
      categories: ["2000", "2004", "2008", "2012", "2016", "2020"],
      series: [
        { name: "Car", values: [120, 135, 142, 138, 125, 110] },
        { name: "Bus", values: [60, 58, 55, 62, 70, 78] },
        { name: "Bicycle", values: [8, 10, 15, 24, 36, 45] },
      ],
    },
  },
  {
    id: "wp-t1-bar-01",
    taskType: "TASK1",
    questionType: "bar_chart",
    prompt: "The chart below shows the percentage of household income spent on housing, food, transport and leisure in three regions of Westland in 2022.",
    instructions: T1,
    minWords: 150,
    timeMinutes: 20,
    isDiagnostic: false,
    visual: {
      kind: "bar",
      title: "Household spending by category in three regions of Westland, 2022",
      unit: "%",
      xLabel: "Category",
      yLabel: "Share of household income (%)",
      categories: ["Housing", "Food", "Transport", "Leisure"],
      series: [
        { name: "North", values: [28, 14, 13, 9] },
        { name: "Central", values: [24, 23, 10, 11] },
        { name: "South", values: [20, 26, 16, 6] },
      ],
    },
  },
  {
    id: "wp-t1-pie-01",
    taskType: "TASK1",
    questionType: "pie_chart",
    prompt: "The pie charts below show the sources of electricity generated in Eastland in 2000 and 2020.",
    instructions: T1,
    minWords: 150,
    timeMinutes: 20,
    isDiagnostic: false,
    visual: {
      kind: "pie",
      title: "Sources of electricity in Eastland, 2000 and 2020",
      unit: "%",
      charts: [
        { label: "2000", slices: [ { name: "Coal", value: 48 }, { name: "Gas", value: 22 }, { name: "Hydro", value: 15 }, { name: "Wind and solar", value: 3 }, { name: "Nuclear", value: 12 } ] },
        { label: "2020", slices: [ { name: "Coal", value: 21 }, { name: "Gas", value: 30 }, { name: "Hydro", value: 16 }, { name: "Wind and solar", value: 23 }, { name: "Nuclear", value: 10 } ] },
      ],
    },
  },
  {
    id: "wp-t1-table-01",
    taskType: "TASK1",
    questionType: "table",
    prompt: "The table below shows the number of international students at universities in four cities in 2010, 2015 and 2020.",
    instructions: T1,
    minWords: 150,
    timeMinutes: 20,
    isDiagnostic: false,
    visual: {
      kind: "table",
      title: "International students at universities in four cities (thousands)",
      unit: "thousand students",
      rowHeader: "City",
      columns: ["2010", "2015", "2020"],
      rows: [
        { label: "Northport", values: [12, 18, 25] },
        { label: "Riverton", values: [20, 21, 19] },
        { label: "Lakeside", values: [5, 9, 16] },
        { label: "Hillcrest", values: [15, 14, 8] },
      ],
    },
  },
  {
    id: "wp-t1-process-01",
    taskType: "TASK1",
    questionType: "process",
    prompt: "The diagram below shows how used glass bottles are recycled to make new bottles.",
    instructions: T1,
    minWords: 150,
    timeMinutes: 20,
    isDiagnostic: false,
    visual: {
      kind: "process",
      title: "Recycling glass bottles",
      cycle: true,
      steps: [
        { label: "Collection", detail: "Used bottles are collected from homes and recycling banks." },
        { label: "Transport", detail: "They are taken by lorry to a recycling plant." },
        { label: "Sorting", detail: "The bottles are separated by colour: clear, green and brown." },
        { label: "Cleaning", detail: "They are washed to remove labels and dirt." },
        { label: "Crushing", detail: "The glass is broken into small pieces called cullet." },
        { label: "Melting", detail: "The cullet is heated in a furnace at about 1,500°C." },
        { label: "Moulding", detail: "The molten glass is shaped into new bottles." },
        { label: "Distribution", detail: "The new bottles are filled and sent to shops." },
      ],
    },
  },
  {
    id: "wp-t1-map-01",
    taskType: "TASK1",
    questionType: "map",
    prompt: "The maps below show the village of Elmford in 1995 and today.",
    instructions: T1,
    minWords: 150,
    timeMinutes: 20,
    isDiagnostic: false,
    visual: {
      kind: "map",
      title: "Elmford village, 1995 and today",
      compass: true,
      maps: [
        {
          label: "1995",
          features: [
            { name: "Farmland", type: "green", x: 2, y: 2, w: 52, h: 38 },
            { name: "Forest", type: "green", x: 60, y: 2, w: 25, h: 38 },
            { name: "River", type: "water", x: 88, y: 0, w: 10, h: 100 },
            { name: "Main road", type: "road", x: 0, y: 45, w: 88, h: 7 },
            { name: "Houses", type: "building", x: 5, y: 60, w: 30, h: 25 },
            { name: "Shop", type: "building", x: 44, y: 60, w: 12, h: 12 },
            { name: "Primary school", type: "building", x: 64, y: 60, w: 18, h: 18 },
          ],
        },
        {
          label: "Today",
          features: [
            { name: "Housing estate", type: "building", x: 2, y: 2, w: 52, h: 38 },
            { name: "Forest", type: "green", x: 60, y: 2, w: 25, h: 18 },
            { name: "Car park", type: "facility", x: 60, y: 24, w: 25, h: 16 },
            { name: "River", type: "water", x: 88, y: 0, w: 10, h: 100 },
            { name: "Main road", type: "road", x: 0, y: 45, w: 88, h: 7 },
            { name: "Houses", type: "building", x: 5, y: 60, w: 30, h: 25 },
            { name: "Supermarket", type: "building", x: 40, y: 58, w: 20, h: 16 },
            { name: "Primary school", type: "building", x: 64, y: 60, w: 18, h: 18 },
            { name: "Sports field", type: "green", x: 64, y: 82, w: 18, h: 14 },
          ],
        },
      ],
    },
  },
  {
    id: "wp-t1-mixed-01",
    taskType: "TASK1",
    questionType: "mixed",
    prompt: "The line graph below shows the number of visitors to the Harbour Museum between 2015 and 2023, and the pie chart shows how visitors heard about the museum in 2023.",
    instructions: T1,
    minWords: 150,
    timeMinutes: 20,
    isDiagnostic: false,
    visual: {
      kind: "mixed",
      title: "Harbour Museum visitors",
      parts: [
        {
          kind: "line",
          title: "Visitors to the Harbour Museum, 2015–2023",
          unit: "thousand visitors",
          xLabel: "Year",
          yLabel: "Visitors (thousands)",
          categories: ["2015", "2017", "2019", "2021", "2023"],
          series: [{ name: "Visitors", values: [40, 52, 65, 30, 70] }],
        },
        {
          kind: "pie",
          title: "How visitors heard about the museum, 2023",
          unit: "%",
          charts: [
            { label: "2023", slices: [ { name: "Social media", value: 38 }, { name: "Friends and family", value: 27 }, { name: "Website", value: 20 }, { name: "Newspapers", value: 9 }, { name: "Other", value: 6 } ] },
          ],
        },
      ],
    },
  },
];
