# OmniAgent V3

**A Multi-Agent AI System Powered by LangGraph, MCP, and Gemini**

OmniAgent V3 is an agentic AI system designed to handle software engineering and research tasks through specialised AI agents.

Instead of relying on a single agent with access to every tool, OmniAgent uses a **supervisor-based architecture** that delegates tasks to specialised agents. Each specialist has its own tools, execution limits, and responsibilities.

The system integrates the Model Context Protocol (MCP) to dynamically discover and connect external tools, allowing agents to interact with GitHub repositories, local workspaces, and code execution environments.

> **Project status:** Active development. The multi-agent architecture and MCP integrations are implemented, with ongoing work on execution reliability, context management, and agent evaluations.

---

## Architecture

OmniAgent uses a supervisor-based multi-agent architecture built with LangGraph.

```text
                         User Request
                              |
                              v
                       Supervisor Agent
                              |
                   Analyses and delegates
                              |
                 +------------+------------+
                 |                         |
                 v                         v
          Coding Specialist         Research Specialist
                 |                         |
          Coding Tools               Research Tools
                 |                         |
          +------+------+                   |
          |      |      |                   |
        GitHub Filesystem Docker          Tavily
          MCP     MCP    MCP             Search/Extract
                 |                         |
                 +------------+------------+
                              |
                       Specialist Results
                              |
                              v
                       Supervisor Agent
                              |
                   Continue or FINISH
                              |
                              v
                      Final Synthesis
                              |
                              v
                       Final Response
```

### Supervisor Agent

The supervisor coordinates the overall workflow.

Responsibilities:

- Understand the user's original request.
- Decide which specialist should handle the task.
- Delegate tasks with specific instructions.
- Review results returned by specialist agents.
- Decide whether additional delegation is necessary.
- Trigger final synthesis when sufficient work has been completed.

The supervisor uses structured output to make routing decisions.

### Coding Specialist

The coding specialist handles software engineering tasks, including:

- GitHub repository inspection and analysis.
- Understanding project architecture.
- Reading and searching source files.
- Identifying bugs and potential security vulnerabilities.
- Executing JavaScript code in an isolated Docker environment.

It receives tools dynamically through MCP integration.

### Research Specialist

The research specialist handles web research and information gathering.

Responsibilities:

- Search the web for relevant information.
- Extract content from webpages.
- Gather evidence for research tasks.
- Return findings to the supervisor for further processing.

It uses Tavily for web search and webpage extraction.

### Specialist Finalization

Each specialist has its own finalization stage.

Once its task is complete, the specialist synthesizes its collected findings into a useful result and returns that result to the supervisor.

This prevents the supervisor from having to interpret an unfinished sequence of tool calls.

---

## MCP Integration

OmniAgent uses the **Model Context Protocol (MCP)** to connect specialist agents with external tools.

Rather than hardcoding every external tool directly into the agent, MCP servers expose tools that can be discovered and loaded by the MCP client.

The discovered tools are then made available to the appropriate specialist.

### Integrated MCP Servers

| MCP Server | Purpose | Tools |
|---|---|---|
| GitHub MCP | Remote repository interaction | Repository information, file listing, file reading |
| Filesystem MCP | Local workspace interaction | Directory listing, file reading, file searching |
| Code Execution MCP | JavaScript execution | Docker-based code execution |

### GitHub MCP Server

Provides access to GitHub repositories through the GitHub REST API.

Current capabilities:

- `get_repository_info`
- `list_repository_files`
- `read_repository_file`

### Filesystem MCP Server

Provides controlled access to the local workspace.

Current capabilities:

- `list_directory`
- `read_file`
- `search_files`

The filesystem server uses a configured workspace root to restrict file access.

### Code Execution MCP Server

Provides a Docker-based environment for executing JavaScript code.

The initial execution workflow uses a Node.js Docker image and communicates with the container through standard input and output.

This separates code execution from the main agent process.

---

## Guardrails and Tool Management

OmniAgent includes tool-execution guardrails to control how frequently specialists can invoke tools.

Implemented protections include:

- Individual execution limits for each tool.
- Maximum total tool-call limits.
- Validation of requested tool calls before execution.
- Rejection of unavailable tools.
- Dynamic filtering of tools based on execution limits.
- Tracking tool-call counts across agent iterations.

These controls help prevent uncontrolled tool invocation and provide predictable execution boundaries.

---

## Automated Evaluations

The project includes automated tests for coding-agent tool guardrails.

The tests cover:

- Valid tool calls being permitted.
- Unknown tools being rejected.
- Individual tool limits being enforced.
- Total tool-call limits being enforced.
- Parallel tool requests respecting remaining execution capacity.
- Input counters not being mutated unexpectedly.

Run the guardrail tests:

```bash
node --test evals/coding-agent-guardrails.test.js
```

---

## Observability

OmniAgent integrates **LangSmith** for tracing and debugging agent workflows.

LangSmith helps inspect:

- Supervisor routing decisions.
- Specialist execution.
- LLM calls and token usage.
- MCP tool invocations.
- Tool inputs and outputs.
- Execution duration.
- Agent iteration behaviour.

This makes it easier to understand how tasks move through the multi-agent workflow and identify inefficient execution patterns.

---

## Technology Stack

| Category | Technologies |
|---|---|
| Agent orchestration | LangGraph |
| LLM | Google Gemini |
| LLM integration | LangChain |
| Tool protocol | Model Context Protocol (MCP) |
| Web search | Tavily |
| Code execution | Docker |
| Runtime | Node.js |
| Language | JavaScript, TypeScript |
| Validation | Zod |
| Observability | LangSmith |
| Version control | Git and GitHub |

---

## Project Structure

```text
OmniAgent-V3/
│
├── agents/
│   ├── coding-agent.js
│   ├── research-agent.js
│   └── supervisor.js
│
├── github-mcp-server/
│   ├── src/
│   ├── dist/
│   └── package.json
│
├── filesystem-mcp-server/
│   ├── src/
│   ├── dist/
│   └── package.json
│
├── code-execution-mcp-server/
│   ├── src/
│   ├── dist/
│   └── package.json
│
├── evals/
│   └── coding-agent-guardrails.test.js
│
├── workspace/
│
├── guardrails.js
├── mcp-client.js
├── index.js
├── package.json
├── package-lock.json
└── .env
```

---

## Getting Started

### Prerequisites

Make sure you have installed:

- Node.js
- npm
- Docker Desktop
- Git

You will also need API keys for the services used by the project.

### 1. Clone the repository

```bash
git clone <https://github.com/Unieye1/OmniAgent-v3>
cd OmniAgent-V3
```

### 2. Install dependencies

```bash
npm install
```

Install dependencies for each MCP server as well:

```bash
cd github-mcp-server
npm install
npm run build

cd ../filesystem-mcp-server
npm install
npm run build

cd ../code-execution-mcp-server
npm install
npm run build
```

### 3. Configure environment variables

Create a `.env` file in the project root.

```env
GOOGLE_API_KEY=your_google_api_key
TAVILY_API_KEY=your_tavily_api_key
GITHUB_TOKEN=your_github_token
LANGSMITH_API_KEY=your_langsmith_api_key

LANGSMITH_TRACING=true
LANGSMITH_PROJECT=OmniAgent-V3
```

Use the environment variable names expected by your installed SDK versions and MCP server configurations.

Never commit your actual API keys or secrets.

### 4. Prepare Docker

Make sure Docker Desktop is running.

Pull the Node.js image used by the code execution server:

```bash
docker pull node:22-alpine
```

### 5. Run OmniAgent

From the project root:

```bash
node index.js
```

The application will connect to the configured MCP servers, discover their available tools, and start the multi-agent workflow.

---

## Current Development Focus

OmniAgent V3 is an evolving project. Current areas of improvement include:

- Improving specialist termination and finalization behaviour.
- Optimising conversation context between agent iterations.
- Preventing unnecessary repeated tool calls.
- Improving tool-limit handling and execution reliability.
- Expanding automated evaluations.
- Improving isolation and resource controls for code execution.
- Exploring additional MCP servers and specialist capabilities.

---

## Project Objective

The objective of OmniAgent is to explore how multiple specialised agents can collaborate to solve complex tasks through structured orchestration, dynamically discovered tools, and controlled execution.

The project focuses not only on making agents use tools, but also on building a system that can coordinate work, manage execution boundaries, inspect results, and produce reliable final responses.

**Built as a hands-on exploration of multi-agent systems, tool orchestration, MCP, and agentic AI.**