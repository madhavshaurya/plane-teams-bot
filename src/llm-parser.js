const axios = require('axios');

const invokeUrl = "https://integrate.api.nvidia.com/v1/chat/completions";

const modelsConfig = [
  {
    model: "qwen/qwen3.5-122b-a10b",
    temperature: 0.60,
    top_p: 0.95
  },
  {
    model: "moonshotai/kimi-k2.6",
    temperature: 1.00,
    top_p: 1.00,
    chat_template_kwargs: { "thinking": true }
  },
  {
    model: "deepseek-ai/deepseek-v4-flash",
    temperature: 1.00,
    top_p: 0.95,
    chat_template_kwargs: { "thinking": true, "reasoning_effort": "high" }
  },
  {
    model: "z-ai/glm-5.1",
    temperature: 1.00,
    top_p: 1.00
  }
];

async function invokeWithFallback(prompt) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    console.warn("Missing NVIDIA_API_KEY environment variable.");
    return null;
  }

  const headers = {
    "Authorization": `Bearer ${apiKey}`,
    "Accept": "application/json",
    "Content-Type": "application/json"
  };

  for (const config of modelsConfig) {
    console.log(`Attempting LLM parsing with model: ${config.model}`);
    try {
      const payload = {
        model: config.model,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 1000,
        temperature: config.temperature,
        top_p: config.top_p,
        stream: false
      };

      if (config.chat_template_kwargs) {
        payload.chat_template_kwargs = config.chat_template_kwargs;
      }

      const response = await axios.post(invokeUrl, payload, { 
        headers,
        timeout: 30000 // 30 seconds timeout
      });
      
      let rawText = response.data.choices[0]?.message?.content || "";
      rawText = rawText.trim();
      
      // Attempt to clean markdown
      if (rawText.startsWith('\`\`\`json')) {
        rawText = rawText.replace(/^\`\`\`json/, '').replace(/\`\`\`$/, '').trim();
      } else if (rawText.startsWith('\`\`\`')) {
        rawText = rawText.replace(/^\`\`\`/, '').replace(/\`\`\`$/, '').trim();
      }

      const parsed = JSON.parse(rawText);
      console.log(`Successfully parsed intent using model: ${config.model}`);
      return parsed;
      
    } catch (error) {
      console.error(`Failed with model ${config.model}:`, error?.response?.data || error.message);
      // Fallback continues to the next model in the array
    }
  }

  console.error("All fallback models failed.");
  return null;
}

/**
 * Parses user message using LLM to extract the Plane command intent.
 * @param {string} userMessage The text message from MS Teams
 * @returns {Promise<Object>} The parsed intent and details
 */
async function parseIntent(userMessage) {
  const prompt = `You are an AI assistant that extracts intent for a ticketing system (Plane).
Given the user message, extract the intent and return a JSON object ONLY.

Possible intents:
1. CREATE_ISSUE
2. UPDATE_ISSUE
3. UNKNOWN

The output format must be strictly valid JSON without markdown wrapping.

CRITICAL INSTRUCTIONS:
- Do NOT infer the "assignee" from the person who requested the ticket. If the text says "requested by X", do NOT set X as the assignee.
- ONLY set "assignee" if the text explicitly states to assign the ticket to someone (e.g. "assign to X"). Otherwise, set "assignee" to null.

Structure for CREATE_ISSUE:
{
  "intent": "CREATE_ISSUE",
  "project": "<project name if specified, else null>",
  "title": "<issue title>",
  "description": "<detailed description if any>",
  "assignee": "<name or email of person to assign to, else null>",
  "priority": "<urgent, high, medium, low, none, or null>",
  "state": "<state name e.g. Backlog, Todo, In Progress, Done, or null>",
  "start_date": "<YYYY-MM-DD or null>",
  "due_date": "<YYYY-MM-DD or null>",
  "modules": ["<array of module names>"]
}

Structure for UPDATE_ISSUE:
{
  "intent": "UPDATE_ISSUE",
  "project": "<project name if specified, else null>",
  "issueId": "<The issue UUID or identifier to update>",
  "updates": {
    "title": "<new title>",
    "description": "<new description>",
    "state": "<new state>",
    "priority": "<urgent, high, medium, low, none, or null>",
    "assignee": "<new assignee name or email>",
    "start_date": "<YYYY-MM-DD or null>",
    "due_date": "<YYYY-MM-DD or null>",
    "modules": ["<array of module names>"],
    "comment": "<new comment to add, else null>"
  }
}

Structure for UNKNOWN:
{
  "intent": "UNKNOWN"
}

User Message: "${userMessage}"`;

  const result = await invokeWithFallback(prompt);
  return result || { intent: 'UNKNOWN' };
}

module.exports = { parseIntent };
