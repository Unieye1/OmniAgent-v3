import {
  StateGraph,
  MessagesAnnotation,
  Annotation,
  START,
  END,
} from "@langchain/langgraph";
import { z } from "zod";
import { ToolNode, toolsCondition } from "@langchain/langgraph/prebuilt";
import {
  AIMessage,
  ToolMessage,
  SystemMessage,
  HumanMessage,
} from "@langchain/core/messages";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { tavily } from "@tavily/core";
import { tool } from "@langchain/core/tools";
import { randomUUID } from "node:crypto";

import {
  RESEARCH_AGENT_LIMITS,
  RESEARCH_AGENT_MAX_TOTAL_CALLS,
  validateResearchToolCalls,
} from "../guardrails.js";

const researchModel = new ChatGoogleGenerativeAI({
  model: "gemini-3.5-flash-lite",
  temperature: 0,
});

const tavilyClient = tavily({
  apiKey: process.env.TAVILY_API_KEY,
});

const ResearchAgentState = Annotation.Root({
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

const searchResultsById = new Map();

const webSearchTool = tool(
  async ({ query }) => {
    console.log("Searching Tavily for:", query);

    const response = await tavilyClient.search(query, {
      searchDepth: "basic",
      maxResults: 5,
      includeAnswer: false,
      includeRawContent: false,
      includeImages: false,
    });

    const results = response.results.map((result) => {
      const id = randomUUID();

      searchResultsById.set(id, {
        title: result.title,
        url: result.url,
      });

      return {
        id,
        title: result.title,
        url: result.url,
        content: result.content?.slice(0, 500),
        score: result.score,
        publishedDate: result.publishedDate,
      };
    });

    return JSON.stringify(results, null, 2);
  },
  {
    name: "webSearch",
    description:
      "Search the web for real-time information about a given query.",
    schema: z.object({
      query: z.string().describe("The search query to look up."),
    }),
  },
);

const extractWebpageTool = tool(
  async ({ resultId }) => {
    console.log("Extracting webpage for:", resultId);

    // 1. Resolve the search result ID
    const searchResult = searchResultsById.get(resultId);

    if (!searchResult) {
      return `No search result found for ID: ${resultId}`;
    }

    // 2. Try basic extraction first
    let response = await tavilyClient.extract([searchResult.url], {
      format: "markdown",
      extractDepth: "basic",
    });

    let extracted = response.results?.[0];

    // 3. If basic extraction fails, retry with advanced
    if (!extracted) {
      console.log("Basic extraction failed. Retrying with advanced...");

      response = await tavilyClient.extract([searchResult.url], {
        format: "markdown",
        extractDepth: "advanced",
      });

      extracted = response.results?.[0];
    }

    // 4. Handle failure
    if (!extracted) {
      const failure = response.failedResults?.[0];

      return JSON.stringify({
        error: failure?.error || "Extraction failed",
        url: searchResult.url,
        retryable: true,
      });
    }

    // 5. Return extracted content
    return JSON.stringify({
      title: searchResult.title,
      url: extracted.url,
      content: extracted.rawContent?.slice(0, 12000),
    });
  },
  {
    name: "extractWebpage",
    description:
      "Extract the actual content of a webpage from a previously returned web search result. Pass the result ID from webSearch.",
    schema: z.object({
      resultId: z
        .string()
        .describe(
          "The ID of the search result whose webpage should be extracted.",
        ),
    }),
  },
);

export function createResearchAgent() {
  const researchTools = [webSearchTool, extractWebpageTool];
  async function researchAgentNode(state) {
    const availableTools = researchTools.filter((tool) => {
      const limit = RESEARCH_AGENT_LIMITS[tool.name];

      return (
        limit !== undefined &&
        (state.toolCallCounts[tool.name] ?? 0) < limit &&
        state.totalToolCalls < RESEARCH_AGENT_MAX_TOTAL_CALLS
      );
    });

    if (availableTools.length === 0) {
      return {
        messages: [
          new AIMessage(
            "Research tool-call limits reached. Complete the task using the information already collected.",
          ),
        ],
      };
    }

    const modelWithTools = researchModel.bindTools(availableTools);

    const response = await modelWithTools.invoke([
      {
        role: "system",
        content: `
    You are a research specialist.

    Your responsibilities include:
    - Researching topics using web search.
    - Finding reliable and relevant sources.
    - Extracting webpage content when necessary.
    - Analysing gathered information.
    - Providing accurate, evidence-based findings.

    Use available tools when necessary.
    Do not claim to have researched or extracted information unless tool results confirm it.
    Complete the research task assigned to you.
        `,
      },
      ...state.messages,
    ]);

    return { messages: [response] };
  }
  async function researchToolsNode(state) {
    const lastMessage = state.messages.at(-1);
    const requestedCalls = lastMessage.tool_calls ?? [];

    const { allowedCalls, rejectedCalls, updatedCounts, updatedTotal } =
      validateResearchToolCalls(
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

    if (allowedCalls.length > 0) {
      const permittedTools = researchTools.filter((tool) =>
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

  async function researchFinalizationNode(state) {
    console.log("\n--- RESEARCH FINALIZATION ---");

    const response = await researchModel.invoke([
      new SystemMessage(`
You are finalizing a research task.

Review the original task and all collected research results.

Your responsibilities:
- Summarize the important findings.
- Present relevant facts and supporting sources.
- Include URLs when available.
- Identify missing or incomplete information.
- Never invent facts, sources, or citations.
- Do not request or execute additional tools.
- Provide a clear, structured final answer.
    `),

      new HumanMessage(`
Original research task:
${state.task}

Collected research and tool results:
${JSON.stringify(state.messages, null, 2)}

Produce the final research report now.
    `),
    ]);

    return {
      messages: [response],
    };
  }

  function routeAfterResearchAgent(state) {
    const lastMessage = state.messages.at(-1);

    if (lastMessage?.tool_calls?.length > 0) {
      return "tools";
    }

    return "finalize";
  }

  const graph = new StateGraph(ResearchAgentState)
    .addNode("researchAgent", researchAgentNode)
    .addNode("tools", researchToolsNode)
    .addNode("finalize", researchFinalizationNode)

    .addEdge(START, "researchAgent")

    .addConditionalEdges("researchAgent", routeAfterResearchAgent, {
      tools: "tools",
      finalize: "finalize",
    })

    .addEdge("tools", "researchAgent")
    .addEdge("finalize", END);

  return graph.compile();
}
