import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { loadMcpTools } from "@langchain/mcp-adapters";

export async function connectMcpServers() {
  const githubClient = new Client({
    name: "omniagent-v2-github",
    version: "1.0.0",
  });

  const filesystemClient = new Client({
    name: "omniagent-v2-filesystem",
    version: "1.0.0",
  });

  const codeExecutionClient = new Client({
    name: "omniagent-v2-code-execution",
    version: "1.0.0",
  });

  try {
    // 1. Connect to GitHub MCP server
    const githubTransport = new StdioClientTransport({
      command: "node",
      args: ["./github-mcp-server/dist/index.js"],
    });

    await githubClient.connect(githubTransport);
    console.log("Connected to GitHub MCP server!");

    // 2. Connect to Filesystem MCP server
    const filesystemTransport = new StdioClientTransport({
      command: "node",
      args: ["./filesystem-mcp-server/dist/index.js"],
    });

    await filesystemClient.connect(filesystemTransport);
    console.log("Connected to Filesystem MCP server!");

    // 3. Connect to Code Execution MCP server
    const codeExecutionTransport = new StdioClientTransport({
      command: "node",
      args: ["./code-execution-mcp-server/dist/index.js"],
    });

    await codeExecutionClient.connect(codeExecutionTransport);

    console.log("Connected to Code Execution MCP server!");

    // Discover tools from all servers
    const githubTools = await loadMcpTools("github", githubClient);

    const filesystemTools = await loadMcpTools("filesystem", filesystemClient);

    const codeExecutionTools = await loadMcpTools(
      "code-execution",
      codeExecutionClient,
    );

    // Group tools by their MCP server
    const mcpTools = {
      github: githubTools,
      filesystem: filesystemTools,
      codeExecution: codeExecutionTools,
    };
    


    return {
      clients: [githubClient, filesystemClient, codeExecutionClient],
      mcpTools,
    };
  } catch (error) {
    await Promise.allSettled([
      githubClient.close(),
      filesystemClient.close(),
      codeExecutionClient.close(),
    ]);

    throw error;
  }
}
