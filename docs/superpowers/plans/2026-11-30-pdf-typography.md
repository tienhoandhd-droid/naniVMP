# PDF unit labels and entered-text weight

User requests fixing the particle header symbols/line breaks (≥, µm, m³) and bold entered result text. Root cause: known air/nitrogen BM01 source PDFs use Gungsuh for the four size/unit subheaders, splitting signs/units/superscripts awkwardly; layout writes many data fields with bold font keys.

Approved scope: render the four size subheaders as two complete lines, “≥ 0,5 µm” or “≥ 5,0 µm” then “/m³”, regular Times New Roman sized to stay inside original cells. Render all text filled into gas/steam forms without bold; preserve existing italic style/family and original static titles/labels. Keep exact measurements, limits, comparison signs, metadata, revisions, saved snapshot/template/layout bytes and hashes. No DB writes/migrations, no template upload.

Architecture: shared pure font-key normalizer used when collecting and selecting overlay fonts in both PDF renderers. For the two exact original BM01 PDFs only, a hash-pinned compatibility routine decodes original page content streams and removes BT…ET text operations strictly within the four independently verified header-cell blocks, retaining graphics/clip/marked-content operators. Draw clean two-line labels in those same cells. Avoid a white cover with hidden duplicate text. Each original stream hash/range must match before patching; unknown sources pass through. New output is generated from verified original assets, no mutation of input bytes. Existing footer adapter and entry-name formatting stay in force.

Primary owns all source edits sequentially. Read-only terra specialist may independently verify the exact header text blocks/cell rectangles in private evidence and later review the implementation. No DB/shared-file delegation.

- [x] Audit original page stream ranges/clip boxes for air/nitrogen BM01 only; confirm every removed block contains only the intended size/unit subheader text and no limits/values/borders.
- [x] RED: tests demonstrate bold font keys not normalized and known header text not removed/replaced; include no-op unknown sources and input immutability. Exercise the real renderer privately with original fonts/templates.
- [x] GREEN: minimum shared normalizer and pinned header compatibility patch. No general PDF parser or changes to criteria/layout assets.
- [x] Verify source and browser production PDFs: symbols readable/copyable, old Gungsuh header text absent from active streams, 36 header cells all within bounds, entered data fonts normal, templates/data unchanged. Check all13gas+5steam forms and rerun relevant print/header/footer regressions, including90footer markers. Inspect raster before/after. Typecheck/drift/build/budget.
- [ ] Independent terra review; primary inspect diff/results and address findings. Commit/push official main, gated deploy, verify artifact/live bytes and repeat PDF checks with live bundle. User explicitly requested correcting the website’s printed forms in the ongoing task.
- [ ] Update root/qualification states and private receipt with exact local/pushed/deployed facts. Preserve unrelated output/SQL files.

Rollback: revert web renderer commit through the existing gated workflow. No database restore or source asset replacement. Never restart Supabase or replay earlier equipment additions/migrations.
