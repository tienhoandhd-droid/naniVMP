# Longer Planning Sync and Private Drive Connection

The existing planning sync runs every10minutes. Web-owned A:H, Sheet-owned IJK, protected stable UUID L, changed-only web refresh and open-draft protection remain unchanged. Immediate after-edit execution is not introduced.

Use the existing user-owned n8n Google service connection rather than the expired personal OAuth connection. Give the live-verified service principal writer permission on only the one registered planning workbook, without invitation email or public/domain/folder access. Preserve the user's ownership. Add the principal to the existing sheet-protection editor list without changing other editors, groups or unprotected IJK ranges. The scheduled worker continues to preserve those editors.

The current production migrations, rows and initial bindings are already applied and verified; do not replay them. Verify a real manual sync and one scheduled run before declaring automatic sync active. A failed or uncertain external write remains fenced under the existing recovery protocol. Rollback disables automation first and preserves data; revoking a newly added access grant must remove it fully, not merely downgrade it.
