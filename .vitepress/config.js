// documentation/.vitepress/config.js
export default {
  srcDir: 'docs', // tell VitePress that pages live under /documentation/docs
  cleanUrls: true,
  title: 'Legacy Tools Dashboard',
  description: 'Frontend documentation for the Legacy Tools Dashboard (Vue 3 SPA).',
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/guide/introduction' },
      { text: 'Architecture', link: '/architecture/overview' },
      { text: 'Modules', link: '/modules/overview' },
      { text: 'Backend', link: '/backend/overview' },
      {
        text: 'Improvements',
        items: [
          { text: 'Planned Improvements', link: '/planned-improvements' },
          { text: 'UX / UI Improvements', link: '/ux-ui-improvements' }
        ]
      }
    ],
    sidebar: {
      '/guide/': [
        {
          text: 'Guide',
          items: [
            { text: 'Introduction', link: '/guide/introduction' },
            { text: 'Getting Started', link: '/guide/getting-started' },
            { text: 'Project Structure', link: '/guide/project-structure' }
          ]
        },
        {
          text: 'Meta',
          items: [
            { text: 'Contributing', link: '/contributing' },
            { text: 'Editing These Docs', link: '/readme' }
          ]
        }
      ],
      '/architecture/': [
        {
          text: 'Architecture',
          items: [
            { text: 'Overview', link: '/architecture/overview' },
            { text: 'Routing & Navigation', link: '/architecture/routing-and-navigation' },
            { text: 'Authentication', link: '/architecture/authentication' },
            { text: 'API Layer', link: '/architecture/api-layer' },
            { text: 'State Management', link: '/architecture/state-management' },
            { text: 'Styling & UI', link: '/architecture/styling-and-ui' }
          ]
        }
      ],
      '/modules/': [
        {
          text: 'Modules',
          items: [
            { text: 'Overview', link: '/modules/overview' },
            { text: 'Support Tickets', link: '/modules/support-tickets' },
            { text: 'Email Blaster', link: '/modules/email-blaster' },
            { text: 'Deal Calculator', link: '/modules/deal-calculator' },
            { text: 'Attendance', link: '/modules/attendance' },
            { text: 'Contacts & Admin', link: '/modules/contacts-and-admin' },
            { text: 'Google Drive Export', link: '/modules/google-drive' }
          ]
        }
      ],
      '/backend/': [
        {
          text: 'Backend',
          items: [
            { text: 'Overview', link: '/backend/overview' },
            { text: 'Getting Started', link: '/backend/getting-started' },
            { text: 'Architecture', link: '/backend/architecture' },
            { text: 'Data Model', link: '/backend/data-model' },
            { text: 'Authentication & RBAC', link: '/backend/authentication' }
          ]
        },
        {
          text: 'API Reference',
          items: [
            { text: 'Auth API', link: '/backend/auth-api' },
            { text: 'Support Tickets API', link: '/backend/tickets-api' },
            { text: 'Mailboxes API', link: '/backend/mailboxes-api' },
            { text: 'Deal Calculator API', link: '/backend/deal-calc-api' },
            { text: 'Email Blaster API', link: '/backend/email-api' },
            { text: 'Attendance API', link: '/backend/attendance-api' },
            { text: 'Google Drive API', link: '/backend/drive-api' }
          ]
        },
        {
          text: 'Subsystems',
          items: [
            { text: 'Email Ingestion Pipeline', link: '/backend/email-ingestion' },
            { text: 'Background Workers', link: '/backend/workers' },
            { text: 'Configuration & Deployment', link: '/backend/configuration' },
            { text: 'Known Issues & Gotchas', link: '/backend/known-issues' }
          ]
        }
      ],
      '/': [
        {
          text: 'Improvements',
          items: [
            { text: 'Planned Improvements', link: '/planned-improvements' },
            { text: 'UX / UI Improvements', link: '/ux-ui-improvements' }
          ]
        },
        { text: 'Contributing', link: '/contributing' },
        { text: 'Editing These Docs', link: '/readme' }
      ]
    }
  },
  markdown: { code: { lineNumbers: true } }
}
