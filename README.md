# Plane.so Teams Webhook Integration

This project is a custom Microsoft Teams integration with a self-hosted instance of Plane.so. It allows users to create and update tickets in Plane directly from a Microsoft Teams chat.

Instead of relying on the heavy Azure Bot Framework (which requires Admin App Registrations), this uses a lightweight **Dual-Webhook** architecture:
1. **Outgoing Webhook:** Sends commands from Teams to Vercel.
2. **Incoming Webhook:** Used by Vercel to asynchronously send the success message back to the Teams channel.

## Prerequisites

1. **Vercel Account:** Linked to your personal GitHub account.
2. **Plane API Key:** Generated from your Plane instance (`plane.agilitas.digital`).
3. **NVIDIA NIM API Key:** To parse natural language chat messages using an LLM.

## Setup & Deployment Instructions

### 1. Deploy to Vercel
1. Push this repository to your personal GitHub account.
2. Log into [Vercel](https://vercel.com/) and create a new project.
3. Import the GitHub repository you just created.
4. Deploy the project. You will get a production URL (e.g., `https://plane-teams-bot.vercel.app`).
5. Copy the URL of your Vercel project, and append `/api/messages` to it. You will need this for the next step.

### 2. Configure Teams Outgoing Webhook
1. Go to the Microsoft Teams channel where you want to use the bot.
2. Click the `...` next to the Team name and select **Manage team**.
3. Go to the **Apps** tab.
4. Click **Create an outgoing webhook** in the bottom right corner.
5. Fill in the details:
   - **Name:** `Plane`
   - **Callback URL:** Your Vercel URL (e.g., `https://plane-teams-bot.vercel.app/api/messages`)
   - **Description:** "Plane ticketing integration"
6. Click **Create**. Teams will display a **Security Token** (HMAC token). 
7. Copy this **Security Token**. You will need to add this to Vercel.

### 3. Configure Teams Incoming Webhook
1. In the same channel, click the `...` in the top right corner of the channel -> **Connectors** (or "Get email address/Manage channel"). *Alternatively, go to Apps and search for "Incoming Webhook".*
2. Add an **Incoming Webhook**.
3. Name it `Plane Notifier` (or similar) and click **Create**.
4. Teams will generate a unique URL for this webhook. **Copy this URL**.

### 4. Configure Vercel Environment Variables
Go to your Vercel project settings -> Environment Variables, and add the following keys from your `.env.example` file:

- `TEAMS_WEBHOOK_SECRET`: The Security Token from Step 2
- `TEAMS_INCOMING_WEBHOOK_URL`: The URL from Step 3
- `PLANE_API_KEY`: Your Plane API Key
- `PLANE_WORKSPACE_SLUG`: Your workspace slug on Plane
- `NVIDIA_API_KEY`: Your NVIDIA NIM API key

**Redeploy** the project in Vercel to apply the environment variables!

## Usage
Go to the Teams channel where you installed the webhooks and type:
- *"@Plane Create a ticket for the login bug in erp.agilitas.digital"*

1. Vercel will immediately reply: *"Working on it... ⏳"*
2. The LLM will parse the intent in the background, create the ticket in Plane, and drop a final success message into the channel via the Incoming Webhook.
