/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies are forbidden across the entire repository.',
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: 'no-cross-feature-internals',
      severity: 'error',
      comment:
        'Cross-feature imports under frontend/src/features/<name>/ must go through the target feature root index.ts(x).',
      from: {
        path: '^frontend/src/features/([^/]+)/.+',
        pathNot: '\\.test\\.tsx?$',
      },
      to: {
        path: '^frontend/src/features/([^/]+)/.+',
        pathNot: ['^frontend/src/features/$1/', '^frontend/src/features/[^/]+/index\\.tsx?$'],
      },
    },
    {
      name: 'no-cross-server-module-internals',
      severity: 'error',
      comment:
        'Cross-module imports under server/modules/<name>/ must go through the target module root index.ts.',
      from: {
        path: '^server/modules/([^/]+)/.+',
        pathNot: '\\.test\\.ts$',
      },
      to: {
        path: '^server/modules/([^/]+)/.+',
        pathNot: ['^server/modules/$1/', '^server/modules/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'no-app-to-feature-internals',
      severity: 'error',
      comment:
        'Application shell imports from frontend/src/app/ into features must go through the target feature root index.ts(x).',
      from: {
        path: '^frontend/src/app/',
        pathNot: '\\.test\\.tsx?$',
      },
      to: {
        path: '^frontend/src/features/[^/]+/.+',
        pathNot: '^frontend/src/features/[^/]+/index\\.tsx?$',
      },
    },
    {
      name: 'no-http-to-server-module-internals',
      severity: 'error',
      comment:
        'HTTP route adapters under server/http/ must import server/modules/<name>/ through its root index.ts.',
      from: {
        path: '^server/http/',
        pathNot: '\\.test\\.ts$',
      },
      to: {
        path: '^server/modules/[^/]+/.+',
        pathNot: '^server/modules/[^/]+/index\\.ts$',
      },
    },
    {
      name: 'no-runtime-to-server-module-internals',
      severity: 'error',
      comment:
        'Runtime composition modules under server/runtime/ must import server/modules/<name>/ through its root index.ts.',
      from: {
        path: '^server/runtime/',
        pathNot: '\\.test\\.ts$',
      },
      to: {
        path: '^server/modules/[^/]+/.+',
        pathNot: '^server/modules/[^/]+/index\\.ts$',
      },
    },
    {
      name: 'shared-must-be-pure',
      severity: 'error',
      comment: 'shared/ must not depend on frontend/, server/, or desktop/.',
      from: {
        path: '^shared/',
      },
      to: {
        path: '^(?:frontend|server|desktop)/',
      },
    },
    {
      name: 'no-infra-to-modules',
      severity: 'error',
      comment: 'server/infra/ must not depend on server/modules/.',
      from: {
        path: '^server/infra',
      },
      to: {
        path: '^server/modules',
      },
    },
  ],
  options: {
    doNotFollow: {
      path: 'node_modules',
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: 'tsconfig.json',
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
    },
  },
};
