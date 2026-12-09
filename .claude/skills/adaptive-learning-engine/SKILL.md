---
name: adaptive-learning-engine
description: Use when designing or implementing personalized learning plans, skill mastery, exercise selection, spaced repetition, or mistake-based practice.
---

# Adaptive Learning Engine

## Mission
Select the next most useful learning activity for Salohiddin based on persistent evidence of his skills, mistakes, retention, and recent performance.

The system must be explainable and predictable. Use deterministic application logic for scheduling and mastery; use AI to generate or evaluate language content where semantic judgment is needed.

## Student skill profile
Track at least:
- Grammar accuracy by topic
- Active vocabulary recall and use
- Collocation accuracy
- Sentence construction
- Paragraph development
- Task Achievement
- Task Response
- Coherence and Cohesion
- Lexical Resource
- Grammatical Range and Accuracy

For each skill store:
- proficiency estimate
- confidence / evidence count
- recent performance
- historical trend
- error frequency
- last practiced timestamp
- next review timestamp
- mastery state

Use explicit states:
- Not assessed
- Beginner
- Developing
- Competent
- Strong
- Mastered

Never mark a skill mastered after one correct answer.

## Exercise prioritization
Use a transparent weighted score as an initial policy:
- 35% recurring error frequency
- 25% recent performance
- 20% IELTS importance
- 10% time since last practice / review due
- 10% prerequisite importance

Normalize each input to a documented scale before combining. Make weights configurable and versioned. Avoid double-counting correlated signals.

The resulting priority should be explainable to the student, for example:
"Article usage is scheduled today because it has appeared in several recent writing attempts and your last two practice results were below your target."

## Adaptation rules
- Repeated errors increase targeted practice.
- Consistent success increases difficulty gradually.
- Poor performance reduces difficulty or introduces a scaffold.
- Overdue SRS items are included without overwhelming the session.
- Strong skills receive spaced maintenance rather than endless basic drills.
- Mix review with new learning.
- Avoid serving near-identical questions repeatedly.
- Respect the 90-minute daily budget.
- Do not create a daily plan that exceeds available time.

## Spaced repetition
Implement a configurable SRS algorithm.
Store:
- item status
- review interval
- ease or stability parameter
- due date
- consecutive successful recalls
- last response quality

Support outcomes such as:
- Again
- Difficult
- Good
- Easy

A correct multiple-choice answer alone should not establish active mastery. Include recall and original sentence production for vocabulary where appropriate.

## Mistake intelligence
Store each mistake as a reusable learning signal:
- student
- source attempt or writing submission
- category
- subcategory
- original text / answer
- corrected form
- explanation
- severity
- occurrence timestamp
- recurrence count
- status

Merge repeated instances into a recurring pattern while preserving individual occurrences.

Categories include grammar, vocabulary, collocation, sentence structure, punctuation, coherence, task response, and task achievement.

## Daily plan generation
Default budget is 90 minutes:
- Vocabulary/SRS 15
- Collocations 10
- Grammar 15
- Sentence construction 15
- Paragraph or IELTS writing 25
- Feedback and revision 10

This is a starting distribution. Reallocate time using skill priorities while maintaining a realistic total. Include breaks only if the student chooses them.

## Mastery evidence
Require multiple attempts across different sessions. Consider:
- accuracy
- task difficulty
- independent production
- retention after a delay
- transfer into paragraph or essay writing

## Testing
Test:
- priority calculation
- time-budget constraints
- due-date scheduling
- mastery transitions
- repeated mistake aggregation
- behavior when there is insufficient evidence
- fairness when one skill has many more recorded attempts than another

The system must never infer a student's proficiency from missing data.
