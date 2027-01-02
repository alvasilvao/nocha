// The services Settings → Connectors offers by name. Any other is added by its address.

/** `signIn`: on the service's own page, which lets Nocha register itself. Else `key`: where a key is made, and how. */
export type Service = { name: string; url: string; about: string; signIn?: true; key?: { page: string; steps: string[] } }

export const SERVICES: Service[] = [
  { name: 'Notion', url: 'https://mcp.notion.com/mcp', about: 'Pages and databases', signIn: true },
  { name: 'Linear', url: 'https://mcp.linear.app/mcp', about: 'Issues and projects', signIn: true },
  { name: 'Todoist', url: 'https://ai.todoist.net/mcp', about: 'Tasks and projects', signIn: true },
  {
    name: 'GitHub',
    url: 'https://api.githubcopilot.com/mcp/readonly',
    about: 'Repositories, issues and pull requests, only to read',
    key: {
      // Filled in by its parameters, all of it only to read (GitHub's docs, "Pre-filling fine-grained personal access token details").
      page: 'https://github.com/settings/personal-access-tokens/new?name=Nocha&description=Read-only,+for+Nocha%27s+jobs&expires_in=90&contents=read&issues=read&pull_requests=read',
      steps: [
        'Open GitHub’s token page. The name, 90 days and read-only permissions are filled in.',
        'Under Repository access, choose the repositories your jobs may see.',
        'Generate the token, copy it and paste it here.',
      ],
    },
  },
]
