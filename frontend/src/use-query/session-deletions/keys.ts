export const sessionDeletionKeys = {
  previews: ['session-deletion-preview'] as const,
  preview: (id?: string, parentId?: string) => ['session-deletion-preview', id, parentId] as const,
  status: (operationId: string) => ['session-deletion-status', operationId] as const,
};
