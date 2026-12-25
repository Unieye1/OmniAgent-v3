export const TOOL_LIMITS = {
  webSearch: 2,
  extractWebpage: 3,
  searchGitHubRepositories: 2,

  // GitHub MCP tools
  get_repository_info: 2,
  list_repository_files: 3,
  read_repository_file: 2,
  // Filesystem MCP tools
  list_directory: 3,
  read_file: 3,
  search_files: 2,
  execute_code: 2,
};


export const MAX_TOTAL_TOOL_CALLS = 8;

export function getAvailableTools(tools, toolCallCounts, totalToolCalls) {
  if (totalToolCalls >= MAX_TOTAL_TOOL_CALLS) {
    return [];
  }

  return tools.filter((tool) => {
    const limit = TOOL_LIMITS[tool.name];

    return limit !== undefined && (toolCallCounts[tool.name] ?? 0) < limit;
  });
}

export function getUnavailableToolCalls(toolCalls, availableTools) {
  const availableToolNames = new Set(availableTools.map((tool) => tool.name));

  return toolCalls.filter((call) => !availableToolNames.has(call.name));

}


// ========================================
// CODING AGENT V3 LIMITS
// ========================================

export const CODING_AGENT_LIMITS = {
  get_repository_info: 2,
  list_repository_files: 3,
  read_repository_file: 5,

  list_directory: 3,
  read_file: 5,
  search_files: 2,

  execute_code: 3,
  searchGitHubRepositories: 2,
};

export const CODING_AGENT_MAX_TOTAL_CALLS = 12;

// ==========================================
// CODING AGENT GUARDRAILS
// ==========================================

export function getAvailableCodingTools(
  tools,
  toolCallCounts = {},
  totalToolCalls = 0
) {
  if (totalToolCalls >= CODING_AGENT_MAX_TOTAL_CALLS) {
    return [];
  }

  return tools.filter((tool) => {
    const limit = CODING_AGENT_LIMITS[tool.name];

    return (
      limit !== undefined &&
      (toolCallCounts[tool.name] ?? 0) < limit
    );
  });
}



//-------------------------------------------
export function validateCodingToolCalls(
  requestedCalls,
  toolCallCounts = {},
  totalToolCalls = 0
) {
  const allowedCalls = [];
  const rejectedCalls = [];

  const updatedCounts = { ...toolCallCounts };
  let updatedTotal = totalToolCalls;

  for (const call of requestedCalls) {
    const limit = CODING_AGENT_LIMITS[call.name];
    const currentCount = updatedCounts[call.name] ?? 0;

    if (
      limit === undefined ||
      currentCount >= limit ||
      updatedTotal >= CODING_AGENT_MAX_TOTAL_CALLS
    ) {
      rejectedCalls.push(call);
      continue;
    }

    allowedCalls.push(call);
    updatedCounts[call.name] = currentCount + 1;
    updatedTotal++;
  }

  return {
    allowedCalls,
    rejectedCalls,
    updatedCounts,
    updatedTotal,
  };
}


// ==========================================
// RESEARCH AGENT V3 LIMITS
// ==========================================

export const RESEARCH_AGENT_LIMITS = {
  webSearch: 3,
  extractWebpage: 4,
};

export const RESEARCH_AGENT_MAX_TOTAL_CALLS = 10;

export function validateResearchToolCalls(
  requestedCalls,
  toolCallCounts = {},
  totalToolCalls = 0
) {
  const allowedCalls = [];
  const rejectedCalls = [];

  const updatedCounts = { ...toolCallCounts };
  let updatedTotal = totalToolCalls;

  for (const call of requestedCalls) {
    const limit = RESEARCH_AGENT_LIMITS[call.name];
    const currentCount = updatedCounts[call.name] ?? 0;

    if (
      limit === undefined ||
      currentCount >= limit ||
      updatedTotal >= RESEARCH_AGENT_MAX_TOTAL_CALLS
    ) {
      rejectedCalls.push(call);
      continue;
    }

    allowedCalls.push(call);
    updatedCounts[call.name] = currentCount + 1;
    updatedTotal++;
  }

  return {
    allowedCalls,
    rejectedCalls,
    updatedCounts,
    updatedTotal,
  };
}
