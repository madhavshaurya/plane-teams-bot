const axios = require('axios');

const PLANE_BASE_URL = 'https://plane.agilitas.digital/api/v1';

class PlaneAPI {
  constructor() {
    this.apiKey = process.env.PLANE_API_KEY;
    this.workspaceSlug = process.env.PLANE_WORKSPACE_SLUG;
    
    if (!this.apiKey || !this.workspaceSlug) {
      console.warn('Plane API key or workspace slug not provided in environment variables.');
    }

    this.client = axios.create({
      baseURL: `${PLANE_BASE_URL}/workspaces/${this.workspaceSlug}`,
      headers: {
        'x-api-key': this.apiKey,
        'Content-Type': 'application/json'
      }
    });

    this.projectsCache = null;
    this.membersCache = {};
    this.statesCache = {};
    this.modulesCache = {};
  }

  async getProjects() {
    if (this.projectsCache) return this.projectsCache;
    
    try {
      const response = await this.client.get('/projects/');
      // response.data.results contains the list of projects
      this.projectsCache = response.data.results || [];
      return this.projectsCache;
    } catch (error) {
      console.error('Error fetching Plane projects:', error?.response?.data || error.message);
      return [];
    }
  }

  async resolveProjectId(projectNameOrIdentifier) {
    const projects = await this.getProjects();
    const project = projects.find(p => 
      p.name.toLowerCase() === projectNameOrIdentifier.toLowerCase() || 
      p.identifier.toLowerCase() === projectNameOrIdentifier.toLowerCase() ||
      p.id === projectNameOrIdentifier
    );
    return project ? project : null; // Return full project to get the identifier too
  }

  async getMembers(projectId) {
    if (this.membersCache[projectId]) return this.membersCache[projectId];
    
    try {
      const response = await this.client.get(`/projects/${projectId}/members/`);
      this.membersCache[projectId] = response.data.results || response.data || [];
      return this.membersCache[projectId];
    } catch (error) {
      console.error('Error fetching Plane project members:', error?.response?.data || error.message);
      return [];
    }
  }

  async resolveAssigneeId(projectId, assigneeName) {
    if (!assigneeName) return null;
    const members = await this.getMembers(projectId);
    
    const search = assigneeName.toLowerCase();
    const match = members.find(m => {
      const u = m.member || m.user || m; // Depends on Plane API schema exactly
      const name = (u.display_name || u.first_name || u.name || '').toLowerCase();
      const email = (u.email || '').toLowerCase();
      return name.includes(search) || email.includes(search);
    });

    return match ? (match.member?.id || match.user?.id || match.id) : null;
  }

  async resolveIssueId(projectId, issueIdentifier) {
    if (!issueIdentifier) return null;
    // If it's already a UUID, return it
    if (issueIdentifier.length === 36 && issueIdentifier.includes('-')) return issueIdentifier;
    
    // Check if it's a sequence ID string like "ERPAG-399"
    let searchString = issueIdentifier.toLowerCase();
    const parts = searchString.split('-');
    let sequenceId = null;
    if (parts.length > 1 && !isNaN(parts[parts.length - 1])) {
      sequenceId = parseInt(parts[parts.length - 1], 10);
    }
    
    try {
      // Best way to find an issue by sequence ID or name is to search for it
      const response = await this.client.get(`/projects/${projectId}/work-items/?search=${sequenceId || searchString}`);
      const issues = response.data.results || response.data || [];
      const match = issues.find(i => 
        (sequenceId && i.sequence_id === sequenceId) || 
        i.name.toLowerCase().includes(searchString) ||
        i.id === issueIdentifier
      );
      return match ? match.id : null;
    } catch (error) {
      console.error('Error resolving issue ID:', error?.response?.data || error.message);
      return null;
    }
  }

  async getStates(projectId) {
    if (this.statesCache[projectId]) return this.statesCache[projectId];
    try {
      const response = await this.client.get(`/projects/${projectId}/states/`);
      this.statesCache[projectId] = response.data.results || response.data || [];
      return this.statesCache[projectId];
    } catch (error) {
      console.error('Error fetching states:', error?.response?.data || error.message);
      return [];
    }
  }

  async resolveStateId(projectId, stateName) {
    if (!stateName) return null;
    const states = await this.getStates(projectId);
    const search = stateName.toLowerCase();
    const match = states.find(s => s.name.toLowerCase().includes(search));
    return match ? match.id : null;
  }

  async getModules(projectId) {
    if (this.modulesCache[projectId]) return this.modulesCache[projectId];
    try {
      const response = await this.client.get(`/projects/${projectId}/modules/`);
      this.modulesCache[projectId] = response.data.results || response.data || [];
      return this.modulesCache[projectId];
    } catch (error) {
      console.error('Error fetching modules:', error?.response?.data || error.message);
      return [];
    }
  }

  async resolveModuleIds(projectId, moduleNames) {
    if (!moduleNames || !Array.isArray(moduleNames) || moduleNames.length === 0) return [];
    const modules = await this.getModules(projectId);
    const ids = [];
    for (const mName of moduleNames) {
      const search = mName.toLowerCase();
      const match = modules.find(m => m.name.toLowerCase().includes(search));
      if (match) ids.push(match.id);
    }
    return ids;
  }

  async createIssue(projectName, issueDetails) {
    const project = await this.resolveProjectId(projectName);
    if (!project) {
      throw new Error(`Project ${projectName} not found in Plane.`);
    }
    const projectId = project.id;

    try {
      const payload = {
        name: issueDetails.title,
        description_html: issueDetails.description ? `<p>${issueDetails.description}</p>` : undefined,
      };

      if (issueDetails.assignee) {
        const assigneeId = await this.resolveAssigneeId(projectId, issueDetails.assignee);
        if (assigneeId) payload.assignees = [assigneeId];
      }

      if (issueDetails.priority) payload.priority = issueDetails.priority.toLowerCase();
      if (issueDetails.start_date) payload.start_date = issueDetails.start_date;
      if (issueDetails.due_date) payload.target_date = issueDetails.due_date;
      
      if (issueDetails.state) {
        const stateId = await this.resolveStateId(projectId, issueDetails.state);
        if (stateId) payload.state = stateId;
      }

      if (issueDetails.modules && issueDetails.modules.length > 0) {
        const moduleIds = await this.resolveModuleIds(projectId, issueDetails.modules);
        if (moduleIds.length > 0) payload.module_ids = moduleIds;
      }

      const response = await this.client.post(`/projects/${projectId}/work-items/`, payload);
      // Attach the project prefix identifier so we can construct a nice ticket string (e.g. ERPAG-396)
      return { ...response.data, _project_identifier: project.identifier };
    } catch (error) {
      console.error('Error creating Plane issue:', error?.response?.data || error.message);
      throw error;
    }
  }

  async updateIssue(projectName, rawIssueId, updates) {
    const project = await this.resolveProjectId(projectName);
    if (!project) {
      throw new Error(`Project ${projectName} not found in Plane.`);
    }
    const projectId = project.id;

    const issueId = await this.resolveIssueId(projectId, rawIssueId);
    if (!issueId) {
      throw new Error(`Ticket ${rawIssueId} not found in Plane project ${projectName}.`);
    }

    try {
      const payload = {};
      let needsUpdate = false;
      
      if (updates.title) { payload.name = updates.title; needsUpdate = true; }
      if (updates.description) { payload.description_html = `<p>${updates.description}</p>`; needsUpdate = true; }
      if (updates.priority) { payload.priority = updates.priority.toLowerCase(); needsUpdate = true; }
      if (updates.start_date) { payload.start_date = updates.start_date; needsUpdate = true; }
      if (updates.due_date) { payload.target_date = updates.due_date; needsUpdate = true; }
      
      if (updates.state) {
        const stateId = await this.resolveStateId(projectId, updates.state);
        if (stateId) { payload.state = stateId; needsUpdate = true; }
      }

      if (updates.assignee) {
        const assigneeId = await this.resolveAssigneeId(projectId, updates.assignee);
        if (assigneeId) { payload.assignees = [assigneeId]; needsUpdate = true; }
      }

      if (updates.modules && updates.modules.length > 0) {
        const moduleIds = await this.resolveModuleIds(projectId, updates.modules);
        if (moduleIds.length > 0) { payload.module_ids = moduleIds; needsUpdate = true; }
      }

      let response;
      if (needsUpdate) {
        response = await this.client.patch(`/projects/${projectId}/work-items/${issueId}/`, payload);
      } else {
        // Just fetch it if there's no update (e.g. only comment was provided)
        response = await this.client.get(`/projects/${projectId}/work-items/${issueId}/`);
      }

      if (updates.comment) {
        await this.client.post(`/projects/${projectId}/work-items/${issueId}/comments/`, {
          comment_html: `<p>${updates.comment}</p>`
        });
      }

      return { ...response.data, _project_identifier: project.identifier };
    } catch (error) {
      console.error('Error updating Plane issue:', error?.response?.data || error.message);
      throw error;
    }
  }
}

module.exports = new PlaneAPI();
