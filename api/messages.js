const crypto = require('crypto');
const axios = require('axios');
const { waitUntil } = require('@vercel/functions');
const { parseIntent } = require('../src/llm-parser');
const planeApi = require('../src/plane-api');

const DEFAULT_PROJECT = 'erp.agilitas.digital';

/**
 * Validates the HMAC token sent by the Teams Outgoing Webhook
 */
function verifyTeamsSignature(req) {
  const secret = process.env.TEAMS_WEBHOOK_SECRET;
  if (!secret) return true; // Skip verification if no secret is configured

  const signature = req.headers['authorization'];
  if (!signature) return false;

  const authBuffer = Buffer.from(signature.replace('HMAC ', ''), 'base64');
  
  // Teams sends the raw body as a string. Vercel parses it. We need to stringify it back exactly as it was.
  // In serverless, it's safer to use a robust buffer comparison, but standard JSON.stringify usually works for Teams webhooks.
  const msgBuf = Buffer.from(JSON.stringify(req.body), 'utf8');
  const secretBuf = Buffer.from(secret, 'base64');
  
  const hash = crypto.createHmac('sha256', secretBuf).update(msgBuf).digest();
  
  try {
    return crypto.timingSafeEqual(hash, authBuffer);
  } catch (e) {
    return false;
  }
}

/**
 * Main background task that processes the LLM intent and interacts with Plane
 */
async function processRequestInBackground(text) {
  try {
    const parsedData = await parseIntent(text);
    console.log("Parsed Intent JSON:", JSON.stringify(parsedData, null, 2));
    let cardPayload = {};

    if (parsedData.intent === 'CREATE_ISSUE') {
      const projectName = parsedData.project || DEFAULT_PROJECT;
      const issueDetails = {
        title: parsedData.title,
        description: parsedData.description,
        assignee: parsedData.assignee || 'shaurya.madhav',
        priority: parsedData.priority,
        state: parsedData.state,
        start_date: parsedData.start_date,
        due_date: parsedData.due_date,
        modules: parsedData.modules
      };

      const newIssue = await planeApi.createIssue(projectName, issueDetails);
      const ticketId = `${newIssue._project_identifier}-${newIssue.sequence_id}`;
      const issueUrl = `https://plane.agilitas.digital/${planeApi.workspaceSlug}/projects/${projectName}/issues/${newIssue.id}`;
      
      const facts = [];
      if (newIssue.priority) facts.push({ name: "Priority:", value: newIssue.priority });
      if (issueDetails.assignee) facts.push({ name: "Assignee:", value: issueDetails.assignee });
      if (parsedData.state) facts.push({ name: "State:", value: parsedData.state });
      if (parsedData.start_date) facts.push({ name: "Start Date:", value: parsedData.start_date });
      if (parsedData.due_date) facts.push({ name: "Due Date:", value: parsedData.due_date });
      if (parsedData.modules && parsedData.modules.length > 0) facts.push({ name: "Modules:", value: parsedData.modules.join(', ') });

      cardPayload = {
        "@type": "MessageCard",
        "@context": "http://schema.org/extensions",
        "themeColor": "28A745",
        "summary": `Ticket Created: ${ticketId}`,
        "title": `✅ Ticket Created: ${newIssue.name}`,
        "sections": [{
          "activityTitle": ticketId,
          "activitySubtitle": `Project: ${projectName}`,
          "facts": facts.length > 0 ? facts : undefined
        }],
        "potentialAction": [{
          "@type": "OpenUri",
          "name": "View in Plane",
          "targets": [{ "os": "default", "uri": issueUrl }]
        }]
      };
      
    } else if (parsedData.intent === 'UPDATE_ISSUE') {
      const projectName = parsedData.project || DEFAULT_PROJECT;
      
      const updatedIssue = await planeApi.updateIssue(projectName, parsedData.issueId, parsedData.updates);
      const ticketId = `${updatedIssue._project_identifier}-${updatedIssue.sequence_id}`;
      const issueUrl = `https://plane.agilitas.digital/${planeApi.workspaceSlug}/projects/${projectName}/issues/${updatedIssue.id}`;
      
      const facts = [];
      if (updatedIssue.priority) facts.push({ name: "Priority:", value: updatedIssue.priority });
      if (parsedData.updates.assignee) facts.push({ name: "Assignee:", value: parsedData.updates.assignee });
      if (parsedData.updates.state) facts.push({ name: "State:", value: parsedData.updates.state });
      if (parsedData.updates.start_date) facts.push({ name: "Start Date:", value: parsedData.updates.start_date });
      if (parsedData.updates.due_date) facts.push({ name: "Due Date:", value: parsedData.updates.due_date });
      if (parsedData.updates.modules && parsedData.updates.modules.length > 0) facts.push({ name: "Modules:", value: parsedData.updates.modules.join(', ') });

      cardPayload = {
        "@type": "MessageCard",
        "@context": "http://schema.org/extensions",
        "themeColor": "0076D7",
        "summary": `Ticket Updated: ${ticketId}`,
        "title": `🔄 Ticket Updated: ${updatedIssue.name}`,
        "sections": [{
          "activityTitle": ticketId,
          "activitySubtitle": `Project: ${projectName}`,
          "facts": facts.length > 0 ? facts : undefined
        }],
        "potentialAction": [{
          "@type": "OpenUri",
          "name": "View in Plane",
          "targets": [{ "os": "default", "uri": issueUrl }]
        }]
      };
    } else {
       cardPayload = {
        "@type": "MessageCard",
        "@context": "http://schema.org/extensions",
        "themeColor": "FFC107",
        "summary": "Unknown Intent",
        "title": "⚠️ Unknown Command",
        "sections": [{ "text": "Sorry, I couldn't understand the intent. Try saying 'Create a ticket...' or 'Update issue...'" }]
      };
    }

    // Send final message via Incoming Webhook (Workflows / MessageCard format)
    const incomingWebhookUrl = process.env.TEAMS_INCOMING_WEBHOOK_URL;
    if (incomingWebhookUrl) {
      await axios.post(incomingWebhookUrl, cardPayload);
    } else {
      console.warn("TEAMS_INCOMING_WEBHOOK_URL is not set. The ticket was created, but no reply was sent to Teams.");
    }

  } catch (error) {
    console.error('Error handling message:', error);
    const incomingWebhookUrl = process.env.TEAMS_INCOMING_WEBHOOK_URL;
    if (incomingWebhookUrl) {
      await axios.post(incomingWebhookUrl, {
        "@type": "MessageCard",
        "@context": "http://schema.org/extensions",
        "themeColor": "D70000",
        "summary": "Plane Bot Error",
        "sections": [{
          "text": `❌ **Error:** Failed to process your request. \n${error.message}`
        }]
      });
    }
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end('Method Not Allowed');
  }

  // 1. Verify Request
  if (!verifyTeamsSignature(req)) {
    return res.status(401).json({ type: "message", text: "Unauthorized: Invalid Signature" });
  }

  // 2. Extract Text
  // Teams mentions often include HTML tags (e.g., <at>BotName</at>). Strip them.
  let text = req.body.text || '';
  text = text.replace(/<[^>]*>?/gm, '').trim();

  if (!text) {
    return res.status(200).json({ type: "message", text: "Please provide a message. Example: 'create ticket: login bug'" });
  }

  // 3. Queue the background task and ensure Vercel doesn't kill it
  waitUntil(processRequestInBackground(text));

  // 4. Immediately respond to satisfy the 5-second Outgoing Webhook constraint
  return res.status(200).json({ 
    type: "message", 
    text: "Working on it... ⏳" 
  });
};
