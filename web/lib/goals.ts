import type { Training } from "../../src/harness/types.ts";

export const goals = [
  {
    name: "Clarity",
    cue: "Lead with your main point",
    task: "What can you put in the first sentence?",
    check: "Can I stop after the first sentence and still hear my point?",
  },
  {
    name: "Precision",
    cue: "Replace a general phrase with a detail",
    task: "Which specific result or example fits your answer?",
    check: "Did I use a detail I can verify?",
  },
  {
    name: "Fluency",
    cue: "Say one thought in each breath",
    task: "Where could you pause between ideas?",
    check: "Can I say it again without reading?",
  },
  {
    name: "Reasoning",
    cue: "Connect a reason to your claim",
    task: "How does your example support your point?",
    check: "Did I explain the connection?",
  },
  {
    name: "Interaction",
    cue: "Invite the other person to respond",
    task: "What question could you add about this detail?",
    check: "Does my question pick up a specific detail?",
  },
  {
    name: "Persuasion",
    cue: "Make a request and explain its value",
    task: "What should the listener do next, and why?",
    check: "Is it clear who benefits?",
  },
] as const;

export const scenarios = [
  {
    name: "School consultation",
    motion: "A family is comparing two schools abroad on a limited budget.",
    role: "a parent comparing two schools",
    adviser: "Education consultant",
    budget: "We can spend 24000 dollars per year.",
    deadline: "We need to choose by Friday.",
    objective: "Find out what the family can spend and agree on a shortlist.",
  },
  {
    name: "Contract renewal",
    motion: "A client needs to reduce costs before renewing a service agreement.",
    role: "a purchasing manager",
    adviser: "Account adviser",
    budget: "We need to cut costs by ten percent.",
    deadline: "We must renew by Monday.",
    objective: "Ask which services are essential and agree on revised terms.",
  },
  {
    name: "Delayed launch",
    motion: "A product launch is behind schedule and the team needs a revised plan.",
    role: "a project lead",
    adviser: "Project adviser",
    budget: "We cannot increase the budget.",
    deadline: "We need to launch by Friday.",
    objective: "Find the deadline and agree on what to postpone.",
  },
  {
    name: "Refund request",
    motion: "A traveller needs a refund after a cancelled flight.",
    role: "a traveller with a connecting flight",
    adviser: "Travel adviser",
    budget: "I can spend 150 dollars on a replacement.",
    deadline: "I need to arrive by noon.",
    objective: "Check the travel deadline and agree on a remedy.",
  },
];

export const difficultyNotes = {
  Guided: "Start with shorter questions and more support.",
  Standard: "Explain your ideas and give reasons.",
  Challenge: "Defend precise answers under pressure.",
};

export function lengthNote(mode: Training["mode"], turns: number) {
  if (mode === "Debate" && turns < 6)
    return turns === 2 ? "Position and conclusion only. Choose 6+ for follow-ups." : "One follow-up. Choose 6+ to explore objections.";
  if (mode === "Speech") return "An uninterrupted talk followed by two audience questions.";
  return turns <= 3 ? "A short warm-up." : turns < 12 ? "Explore a topic through follow-up questions." : "Explore one topic in depth.";
}

export const turnNames: Record<number, string> = { 2: "Brief", 3: "Quick", 6: "Practice", 8: "Extended", 12: "Deep dive", 16: "Long form" };

export function topicTitle(mode: Training["mode"], motion: string, area: string) {
  if (mode !== "Conversation") return motion;
  if (/customer service/i.test(motion)) return "Recall a time you contacted customer service.";
  const subjects: Record<string, string> = {
    Education: "a decision at school",
    Negotiation: "a deal you negotiated",
    Travel: "a trip you took",
    Relationships: "a decision with someone close to you",
    Culture: "a tradition you experienced",
    Technology: "technology you used",
    Careers: "a decision at work",
    Leadership: "a time you led a team",
    "Customer service": "a customer service experience",
    "Cities and climate": "a change in your city",
    "Science and media": "a story you read",
    Entrepreneurship: "a business you know",
  };
  return "Talk about " + (subjects[area] ?? "an experience of your own") + ".";
}
