# ui

Reusable UI primitives plus small "create" modals that forms open from a `SlideSelect` "Add New" button. All components are named exports.

## Primitives

| Component | Props | Notes |
|---|---|---|
| [`Button`](Button.tsx) | `variant?: 'primary'\|'secondary'\|'danger'\|'ghost'`, `size?: 'sm'\|'md'\|'lg'`, `loading?`, plus native button attributes | Shows a spinner and disables itself while `loading`. |
| [`Input`](Input.tsx) | `label?`, `error?`, plus native input attributes | `forwardRef`, so it works with `register()`. |
| [`Select`](Select.tsx) | `label?`, `error?`, `options: {value,label}[]`, `placeholder?`, plus native select attributes | `forwardRef`. Not imported anywhere at present; pages use raw `<select>` or `SlideSelect`. |
| [`SlideSelect`](SlideSelect.tsx) | `name`, `label?`, `placeholder?`, `error?`, `disabled?`, `className?`, `panelTitle?`, `options?` (static mode) **or** `queryKey` + `queryFn` + `mapFn` (API mode), `value?`, `displayValue?`, `onChange?(value, option)`, `onAddNew?`, `addNewLabel?` | Searchable right-side slide-over picker with keyboard navigation (arrows, Enter, Escape) and a clear button. In API mode it fetches **once** with `per_page: 500` when first opened and filters client-side; there is no server-side or debounced search. It is controlled (`value`/`onChange`), so with react-hook-form use `watch` + `setValue`. `name` is accepted but not used. |
| [`Modal`](Modal.tsx) | `open`, `onClose`, `title`, `children`, `size?: 'sm'\|'md'\|'lg'\|'xl'` | Centred dialog with a backdrop. |
| [`FilterPanel`](FilterPanel.tsx) | `open`, `onClose`, `children` | Right-side slide-over that hosts filter inputs. It is the standard filter UI on list and report pages. |
| [`DataTable`](DataTable.tsx) | `data: T[]`, `columns: ColumnDef<T>[]`, `loading?`, `onRowClick?(row)` | `@tanstack/react-table` with core and client-side sorting models. Most pages sort server-side through their own header buttons. |
| [`Pagination`](Pagination.tsx) | `currentPage`, `lastPage`, `onPageChange(page)`, `total` | "Total: N records" plus Prev/Next. |
| [`Card`](Card.tsx) | `children`, `className?` | Also exports `CardHeader` and `CardContent`. |
| [`Badge`](Badge.tsx) | `children`, `variant?: 'default'\|'success'\|'warning'\|'danger'\|'info'`, `className?` | Status pill. |
| [`BatchSelect`](BatchSelect.tsx) | `line`, `batches`, `unit?`, `saleDate`, `onChange(batchId)` | Batch of a sales line with expiry and stock, and a warning when none is chosen or it has expired. |
| [`BatchWarningModal`](BatchWarningModal.tsx) | `open`, `warnings`, `onCancel`, `onSell` | "Sell Anyway" question before saving such a sale. |
| [`CanAccess`](CanAccess.tsx) | `permission`, `children` | Renders children only if `usePermissions().hasPermission(permission)`. **Currently unused**; pages call `hasPermission` directly. |

## Quick-create modals

Each takes `open`, `onClose` and `onCreated?(entity)`, posts through the matching API module, and shows a toast.

| Component | Extra props | API |
|---|---|---|
| [`PartyFormModal`](PartyFormModal.tsx) | `defaultType?: 'customer'\|'vendor'\|'both'` | `partiesApi.create`. Fields: name, GSTIN, PAN, phone, email, address, city, state, pincode. |
| [`BatchFormModal`](BatchFormModal.tsx) | `itemId`, `itemName?` | `batchesApi.create(itemId, …)`. Used by PurchaseInvoiceFormPage. |
| [`UnitFormModal`](UnitFormModal.tsx) | | `unitsApi.create({ value, label, status: 'active' })` |
| [`ItemGroupFormModal`](ItemGroupFormModal.tsx) | | `itemGroupsApi.create({ name, parent_id })`; loads groups to pick a parent |
| [`DepartmentFormModal`](DepartmentFormModal.tsx) | | `departmentsApi.create` |
| [`DesignationFormModal`](DesignationFormModal.tsx) | | `designationsApi.create` |
