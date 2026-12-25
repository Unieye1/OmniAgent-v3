import "dotenv/config";
import {
  StateGraph,
  MessagesAnnotation,
  MessagesValue,
  StateSchema,
  ReducedValue,
  START,
  END,
} from "@langchain/langgraph";
import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import * as z from "zod";

import { connectMcpServers } from "./mcp-client.js";
import { getAvailableTools, getUnavailableToolCalls } from "./guardrails.js";
import { createCodingAgent } from "./agents/coding-agent.js";
import { createResearchAgent } from "./agents/research-agent.js";
import { supervisorNode, synthesizeFinalAnswer } from "./agents/supervisor.js";

const State = new StateSchema({
  messages: MessagesValue,

  task: z.string().default(""),

  next: z.enum(["coding", "research", "FINISH"]).default("FINISH"),

  delegatedTask: z.string().default(""),

  agentResults: z
    .array(
      z.object({
        agent: z.string(),
        task: z.string(),
        result: z.string(),
      }),
    )
    .default([]),

  supervisorReasoning: z.string().default(""),

  finalAnswer: z.string().default(""),
  delegationCount: z.number().default(0),
});

// Connect to MCP server and discover tools
const { clients, mcpTools } = await connectMcpServers();

const codingTools = [
  ...mcpTools.github,
  ...mcpTools.filesystem,
  ...mcpTools.codeExecution,
];

const codingGraph = createCodingAgent(codingTools);
const researchGraph = createResearchAgent();

async function codingAgentNode(state) {
  console.log("\n--- CODING SPECIALIST STARTED ---");
  console.log("Assigned task:", state.delegatedTask);

  const result = await codingGraph.invoke({
    task: state.delegatedTask,
    messages: [new HumanMessage(state.delegatedTask)],
  });
  const finalMessage = result.messages.at(-1);
  return {
    agentResults: [
      ...(state.agentResults ?? []),
      {
        agent: "coding",
        task: state.delegatedTask,
        result: finalMessage?.content ?? "No result returned.",
      },
    ],
  };
}

async function researchAgentNode(state) {
  console.log("\n--- RESEARCH SPECIALIST ---");

  const result = await researchGraph.invoke({
    task: state.delegatedTask,
    messages: [new HumanMessage(state.delegatedTask)],
  });

  return {
    agentResults: [
      ...(state.agentResults ?? []),
      {
        agent: "research",
        task: state.delegatedTask,
        result:
          result.messages.filter((message) => message.getType() === "ai").at(-1)
            ?.content ?? "No research result returned.",
      },
    ],
  };
}

function routeAfterSupervisor(state) {
  console.log("\n--- SUPERVISOR ROUTER ---");
  console.log("Next:", state.next);

  return state.next;
}

const graph = new StateGraph(State)
  .addNode("supervisor", supervisorNode)
  .addNode("codingAgent", codingAgentNode)
  .addNode("researchAgent", researchAgentNode)
  .addNode("finalize", synthesizeFinalAnswer)

  .addEdge(START, "supervisor")

  .addConditionalEdges("supervisor", routeAfterSupervisor, {
    coding: "codingAgent",
    research: "researchAgent",
    FINISH: "finalize",
  })

  .addEdge("codingAgent", "supervisor")
  .addEdge("researchAgent", "supervisor")
  .addEdge("finalize", END)

  .compile();

try {
  const userTask =
    "Check my repo https://github.com/unieye1/OmniAgent-v2 and tell me about any vulnerabilities you find in the code.";

  const result = await graph.invoke({
    task: userTask,
    messages: [
      {
        role: "user",
        content: userTask,
      },
    ],
  });

  console.log("\n--- FINAL GRAPH STATE ---");
  console.log(JSON.stringify(result, null, 2));

  console.log("\n--- AGENT RESULTS ---");
  console.log(result.agentResults);
} finally {
  console.log("\nClosing GitHub MCP connection...");

  await Promise.all(clients.map((client) => client.close()));

  console.log("GitHub MCP connection closed.");
}
