import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { z } from "zod";
import { SystemMessage, HumanMessage } from "@langchain/core/messages";

// 1. Initialize the supervisor's LLM
const supervisorModel = new ChatGoogleGenerativeAI({
  model: "gemini-3.5-flash-lite",
  temperature: 0,
});

const MAX_DELEGATIONS = 6;

// 2. Define the supervisor's possible decisions
const routingSchema = z.object({
  next: z
    .enum(["coding", "research", "FINISH"])
    .describe("The agent to delegate the task to, or FINISH."),
  task: z
    .string()
    .describe("The specific task to delegate to the selected agent."),
  reasoning: z.string().describe("Why this agent was selected."),
});



// 3. Require structured routing decisions
const router = supervisorModel.withStructuredOutput(routingSchema);



export async function synthesizeFinalAnswer(state) {
  console.log("\n--- FINAL SYNTHESIS ---");

  const response = await supervisorModel.invoke([
    new SystemMessage(`
You are the final response generator of a multi-agent AI system.

Combine the specialist findings into one accurate, useful response.

Rules:
- Use the collected results.
- Do not invent findings.
- Mention incomplete work or limitations.
- Avoid unnecessary repetition.
- Provide a clear, structured final answer.
    `),

    new HumanMessage(`
Original user request:
${state.task}

Collected specialist results:
${JSON.stringify(state.agentResults ?? [], null, 2)}

Produce the final answer.
    `),
  ]);

  return {
    finalAnswer: response.content,
  };
}

// 4. Supervisor node
export async function supervisorNode(state) {
  if (state.delegationCount >= MAX_DELEGATIONS) {
    console.log("--- DELEGATION LIMIT REACHED ---");

    return {
      next: "FINISH",
      delegatedTask: "",
      supervisorReasoning:
        "Maximum delegation limit reached. Proceeding to final synthesis.",
    };
  }
  const response = await router.invoke([
    {
      role: "system",
      content: `
You are the supervisor of a multi-agent AI system.

You coordinate two specialist agents:

1. coding: Handles software development tasks,
   local project inspection, GitHub code analysis,
   debugging, and code execution.

2. research: Handles web research, information gathering,
   and research-based questions.

Your responsibilities:
- Understand the user's original request.
- Delegate work to the appropriate specialist.
- You may delegate to another specialist if the task requires it.
- Review the results returned by specialists.
- Choose FINISH when sufficient work has been completed.

Do not perform the specialist's work yourself.
      `,
    },
    {
      role: "user",
      content: `
Original request:
${state.task}

Results collected so far:
${JSON.stringify(state.agentResults ?? [])}

Choose the next action.
      `,
    },
  ]);

  console.log("\n--- SUPERVISOR DECISION ---");
  console.log(response);

  return {
    next: response.next,
    delegatedTask: response.task,
    supervisorReasoning: response.reasoning,

    delegationCount:
      response.next === "FINISH"
        ? state.delegationCount
        : state.delegationCount + 1,
  };
}
