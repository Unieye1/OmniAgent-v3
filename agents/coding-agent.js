import {
  StateGraph,
  MessagesAnnotation,
  Annotation,
  START,
  END,
} from "@langchain/langgraph";
import {
  AIMessage,
  ToolMessage,
  SystemMessage,
  HumanMessage,
} from "@langchain/core/messages";
import { ToolNode, toolsCondition } from "@langchain/langgraph/prebuilt";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import {
  getAvailableCodingTools,
  validateCodingToolCalls,
} from "../guardrails.js";
import { tool } from "@langchain/core/tools";
import { randomUUID } from "node:crypto";
import { z } from "zod";

const codingModel = new ChatGoogleGenerativeAI({
  model: "gemini-3.5-flash-lite",
  temperature: 0,
});

const CodingAgentState = Annotation.Root({
  ...MessagesAnnotation.spec,

  task: Annotation(),
  toolCallCounts: Annotation({
    reducer: (current, update) => update,
    default: () => ({}),
  }),
  totalToolCalls: Annotation({
    reducer: (current, update) => update,
    default: () => 0,
  }),
});

//Native tool

const githubSearchTool = tool(
  async ({ query }) => {
    console.log("Searching GitHub for:", query);

    const url = new URL("https://api.github.com/search/repositories");
    url.searchParams.set("q", query);
    url.searchParams.set("sort", "stars");
    url.searchParams.set("order", "desc");
    url.searchParams.set("per_page", "5");

    const headers = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };

    // Optional authentication
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    const response = await fetch(url, { headers });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`GitHub API error: ${response.status} - ${error}`);
    }

    const data = await response.json();

    const repositories = data.items.map((repo) => ({
      name: repo.full_name,
      description: repo.description,
      url: repo.html_url,
      stars: repo.stargazers_count,
      language: repo.language,
      updatedAt: repo.updated_at,
    }));

    return JSON.stringify(repositories, null, 2);
  },
  {
    name: "searchGitHubRepositories",
    description:
      "Search GitHub repositories. Provide a concise search query containing keywords, programming languages, or topics. Use GitHub search syntax when appropriate.",
    schema: z.object({
      query: z
        .string()
        .describe(
          "GitHub repository search query. Examples: RAG projects language:JavaScript, LangGraph examples, or AI agents topic:agent",
        ),
    }),
  },
);

export function createCodingAgent(codingTools) {
  const allCodingTools = [...codingTools, githubSearchTool];

  async function codingAgentNode(state) {
    const availableTools = getAvailableCodingTools(
      allCodingTools,
      state.toolCallCounts,
      state.totalToolCalls,
    );

    if (availableTools.length === 0) {
      return {
        messages: [
          new AIMessage(
            "Tool-call limits reached. Complete the task using the information already collected.",
          ),
        ],
      };
    }

    const codingModelWithTools = codingModel.bindTools(availableTools);

    const response = await codingModelWithTools.invoke([
      {
        role: "system",
        content: `
You are a software engineering specialist.

Your responsibilities include:
- Inspecting local and remote codebases.
- Understanding project architecture.
- Identifying bugs and security vulnerabilities.
- Debugging and improving code.
- Executing JavaScript to test logic and verify solutions.

Use available tools when necessary.
Never claim that you inspected or executed something unless the tool results confirm it.
Return a clear result when your assigned task is complete.
      `,
      },
      ...state.messages,
    ]);

    return {
      messages: [response],
    };
  }

  async function codingToolsNode(state) {
    const lastMessage = state.messages.at(-1);
    const requestedCalls = lastMessage.tool_calls ?? [];

    const { allowedCalls, rejectedCalls, updatedCounts, updatedTotal } =
      validateCodingToolCalls(
        requestedCalls,
        state.toolCallCounts,
        state.totalToolCalls,
      );

    const rejectedMessages = rejectedCalls.map(
      (call) =>
        new ToolMessage({
          tool_call_id: call.id,
          name: call.name,
          content: `Tool call rejected: ${call.name} is unavailable or its execution limit has been reached.`,
        }),
    );

    let executedMessages = [];

    // Execute only the calls that passed validation.
    if (allowedCalls.length > 0) {
      const permittedTools = allCodingTools.filter((tool) =>
        allowedCalls.some((call) => call.name === tool.name),
      );

      const dynamicToolNode = new ToolNode(permittedTools);

      const permittedMessage = new AIMessage({
        content: lastMessage.content,
        tool_calls: allowedCalls,
      });

      const result = await dynamicToolNode.invoke({
        messages: [permittedMessage],
      });

      executedMessages = result.messages;
    }

    // Combine execution results and rejection responses.
    const resultsById = new Map();

    for (const message of [...executedMessages, ...rejectedMessages]) {
      resultsById.set(message.tool_call_id, message);
    }

    const orderedMessages = requestedCalls
      .map((call) => resultsById.get(call.id))
      .filter(Boolean);

    return {
      messages: orderedMessages,
      toolCallCounts: updatedCounts,
      totalToolCalls: updatedTotal,
    };
  }

  async function codingFinalizationNode(state) {
    console.log("\n--- CODING FINALIZATION ---");

    const response = await codingModel.invoke([
      new SystemMessage(`
You are finalizing a software engineering task.

Review the original task and all collected tool results.

Your responsibilities:
- Summarize what was successfully inspected.
- Report verified bugs and security vulnerabilities.
- Explain relevant findings and their evidence.
- Clearly identify failed tool calls or incomplete investigations.
- Never invent findings or claim something was verified when it wasn't.
- Do not request or execute additional tools.
- Provide a clear, structured final report.
    `),

      new HumanMessage(`
Original task:
${state.task}

Collected conversation and tool results:
${JSON.stringify(state.messages, null, 2)}

Produce the final coding report now.
    `),
    ]);

    return {
      messages: [response],
    };
  }

  function routeAfterCodingAgent(state) {
    const lastMessage = state.messages.at(-1);

    if (lastMessage?.tool_calls?.length > 0) {
      return "tools";
    }

    return "finalize";
  }

  const graph = new StateGraph(CodingAgentState)
    .addNode("codingAgent", codingAgentNode)
    .addNode("tools", codingToolsNode)
    .addNode("finalize", codingFinalizationNode)

    .addEdge(START, "codingAgent")

    .addConditionalEdges("codingAgent", routeAfterCodingAgent, {
      tools: "tools",
      finalize: "finalize",
    })

    .addEdge("tools", "codingAgent")
    .addEdge("finalize", END);

  return graph.compile();
}
