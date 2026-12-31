import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useNavigate, useParams } from "react-router-dom";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useFYBounds } from "@/hooks/useFinancialYear";
import { useBatches } from "@/hooks/useBatches";
import { useAuthStore } from "@/store/authStore";
import { useDateStore } from "@/store/dateStore";
import { partiesApi } from "@/api/parties";
import { itemsApi, godownsApi, stockLedgerApi } from "@/api/inventory";
import { salesInvoicesApi } from "@/api/sales";
import { formatCurrency, calcGST, round2, calcRoundOff, dateToUtcIso, apiDateToLocalDate } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { SlideSelect } from "@/components/ui/SlideSelect";
import { PartyFormModal } from "@/components/ui/PartyFormModal";
import { BatchSelect } from "@/components/ui/BatchSelect";
import { BatchWarningModal } from "@/components/ui/BatchWarningModal";
import { Plus, ArrowLeft, X } from "lucide-react";
import { saveDocument } from "@/lib/sync";
import toast from "react-hot-toast";
import { tr } from "@/i18n";

const lineSchema = z.object({
  item_id: z.string().min(1, tr('Item required')),
  godown_id: z.string().min(1, tr('Godown required')),
  batch_id: z.string().optional(),
  quantity: z.coerce.number().min(0.001, tr('Min 0.001')),
  unit: z.string().optional(),
  conversion_factor: z.coerce.number().optional().default(1),
  rate: z.coerce.number().min(0),
  discount_percent: z.coerce.number().min(0).max(100).optional().default(0),
  gst_rate: z.coerce.number().min(0).optional().default(18),
});

const invoiceSchema = z.object({
  invoice_number: z.string().optional(),
  party_id: z.string().min(1, tr('Customer is required')),
  invoice_date: z.string().min(1, tr('Date is required')),
  due_date: z.string().optional(),
  is_inter_state: z.boolean().optional().default(false),
  notes: z.string().optional(),
  lines: z.array(lineSchema).min(1, tr('Add at least one item')),
});

type InvoiceForm = z.infer<typeof invoiceSchema>;

const makeEmptyLine = (defaultGodownId = ""): InvoiceForm["lines"][number] => ({
  item_id: "",
  godown_id: defaultGodownId,
  batch_id: "",
  quantity: 1,
  unit: undefined,
  conversion_factor: 1,
  rate: 0,
  discount_percent: 0,
  gst_rate: 18,
});

export default function SalesInvoiceFormPage2() {
  usePageTitle(tr('Sales Invoice'));
  const navigate = useNavigate();
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const isEditMode = Boolean(invoiceId);
  const queryClient = useQueryClient();
  const { selectedDate } = useDateStore();
  const fyBounds = useFYBounds();
  const [showAddCustomer, setShowAddCustomer] = useState(false);

  const validatedSchema = useMemo(() => {
    if (!fyBounds) return invoiceSchema;
    return invoiceSchema.superRefine((data, ctx) => {
      if (data.invoice_date && (data.invoice_date < fyBounds.start || data.invoice_date > fyBounds.end)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: tr('Date must be within FY {label}', { label: fyBounds.label }), path: ["invoice_date"] });
      }
    });
  }, [fyBounds?.start, fyBounds?.end, fyBounds?.label]);

  const { data: customersData } = useQuery({
    queryKey: ["parties-customers"],
    queryFn: () => partiesApi.list({ per_page: "500", type: "customer" }),
    select: (res) => res.data,
  });

  const { data: itemsData } = useQuery({
    queryKey: ["items-all"],
    queryFn: () => itemsApi.list({ per_page: "500" }),
    select: (res) => res.data,
  });

  const { data: godownsData } = useQuery({
    queryKey: ["godowns-all"],
    queryFn: () => godownsApi.list({ per_page: "500" }),
    select: (res) => res.data,
  });

  const { data: invoiceData, isLoading: isInvoiceLoading } = useQuery({
    queryKey: ["sales-invoice", invoiceId],
    queryFn: () => salesInvoicesApi.get(invoiceId!),
    enabled: isEditMode,
    select: (res) => res.data.data,
  });

  const defaultGodownId =
    (godownsData?.data ?? []).find((g) => g.is_default)?.id ??
    (godownsData?.data ?? [])[0]?.id ??
    "";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    setValue,
    formState: { errors },
  } = useForm<InvoiceForm>({
    resolver: zodResolver(validatedSchema) as any,
    defaultValues: {
      invoice_number: "",
      party_id: "",
      invoice_date: selectedDate,
      due_date: "",
      is_inter_state: false,
      notes: "",
      lines: [makeEmptyLine()],
    },
  });

  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const watchedLines = watch("lines");
  const isInterState = watch("is_inter_state");
  const company = useAuthStore((state) => state.user?.company);

  useEffect(() => {
    if (isEditMode || !defaultGodownId) {
      return;
    }

    const currentLines = watch("lines") ?? [];
    currentLines.forEach((line, index) => {
      if (!line.godown_id) {
        setValue(`lines.${index}.godown_id`, defaultGodownId, {
          shouldDirty: false,
        });
      }
    });
  }, [defaultGodownId, isEditMode, setValue, watch]);

  useEffect(() => {
    if (!invoiceData) {
      return;
    }

    if (invoiceData.status !== "draft") {
      toast.error(tr('Only draft invoices can be edited'));
      navigate("/sales/invoices");
      return;
    }

    reset({
      invoice_number: invoiceData.invoice_number ?? "",
      party_id: invoiceData.party_id,
      invoice_date: apiDateToLocalDate(invoiceData.invoice_date as string),
      due_date: invoiceData.due_date ?? "",
      is_inter_state: invoiceData.is_inter_state,
      notes: invoiceData.notes ?? "",
      lines: invoiceData.lines?.map((line) => ({
        item_id: line.item_id,
        godown_id:
          (line as unknown as { godown_id?: string }).godown_id ??
          defaultGodownId,
        batch_id: line.batch_id ?? "",
        quantity: line.quantity,
        unit: line.unit ?? undefined,
        conversion_factor: line.conversion_factor ?? 1,
        rate: line.rate,
        discount_percent: line.discount_percent,
        gst_rate: line.gst_rate,
      })) ?? [makeEmptyLine(defaultGodownId)],
    });
  }, [defaultGodownId, invoiceData, navigate, reset]);

  // Auto-detect inter-state based on customer state
  useEffect(() => {
    const customerId = watch("party_id");
    if (!customerId || !company) {
      return;
    }

    const customer = (customersData?.data ?? []).find(
      (c) => c.id === customerId,
    );
    if (!customer) {
      return;
    }

    const autoIsInterState =
      company.state_code !== (customer.state_code ?? company.state_code);
    setValue("is_inter_state", autoIsInterState, { shouldDirty: true });
  }, [watch("party_id"), company, customersData, setValue]);

  // Kept while this form is open, so pressing Save again after a lost response cannot create a second invoice
  const [newInvoiceId] = useState(() => crypto.randomUUID());

  const createMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => saveDocument("sales", "create", newInvoiceId, data),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["sales-invoices"] });
      toast.success(result === "saved" ? tr('Sales invoice created') : tr('Saved offline — will sync when back online'));
      navigate("/sales/invoices");
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) => saveDocument("sales", "update", id, data),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["sales-invoices"] });
      if (invoiceId) {
        queryClient.invalidateQueries({
          queryKey: ["sales-invoice", invoiceId],
        });
      }
      toast.success(result === "saved" ? tr('Sales invoice updated') : tr('Saved offline — will sync when back online'));
      navigate("/sales/invoices");
    },
  });

  const itemMap = useMemo(
    () => new Map((itemsData?.data ?? []).map((item) => [item.id, item])),
    [itemsData?.data],
  );

  const batchLines = (watchedLines ?? []).flatMap((l) => {
    const item = itemMap.get(l.item_id);
    return item?.is_batch_tracked ? [{ itemId: item.id, name: item.name, batchId: l.batch_id }] : [];
  });
  const invoiceDate = watch("invoice_date");
  const { batchesOf, warnings: batchWarnings } = useBatches(batchLines, invoiceDate);
  // The invoice waiting for an answer about its batches
  const [asking, setAsking] = useState<InvoiceForm | null>(null);

  const { data: stockSummaryData } = useQuery({
    queryKey: ["stock-summary-all"],
    queryFn: () => stockLedgerApi.summary({ per_page: "999" }),
    select: (res) => res.data,
  });

  const stockSummaryMap = useMemo(() => {
    const map = new Map<string, number>();
    (stockSummaryData?.data ?? []).forEach((row) => {
      const key = `${row.item_id}:${row.godown_id}`;
      map.set(key, Number(row.current_stock ?? 0));
    });
    return map;
  }, [stockSummaryData?.data]);

  const customerOptions = (customersData?.data ?? []).map((p) => ({
    value: p.id,
    label: p.name,
    subtitle: p.type ?? tr('customer'),
  }));
  const itemOptions = (itemsData?.data ?? []).map((i) => ({
    value: i.id,
    label: i.name,
    subtitle: i.sku ?? i.hsn_code ?? "",
  }));
  const godownOptions = (godownsData?.data ?? []).map((g) => ({
    value: g.id,
    label: g.name,
    subtitle: g.is_default ? tr('Default') : "",
  }));

  const getLineGSTInfo = (lineIndex: number) => {
    const line = watchedLines?.[lineIndex];
    if (!line?.item_id || !line?.rate) return null;

    const selectedItem = itemMap.get(line.item_id);
    if (!selectedItem) return null;

    const customerId = watch("party_id");
    if (!customerId) return null;

    const customer = (customersData?.data ?? []).find(
      (c) => c.id === customerId,
    );
    if (!customer || !company) return null;

    const lineIsInterState =
      company.state_code !== (customer.state_code ?? company.state_code);

    const taxable = calcLineTaxable(line);
    const gst = calcGST(taxable, line.gst_rate ?? 18, lineIsInterState);

    if (lineIsInterState) {
      const igst = selectedItem.igst ?? 0;
      return tr('Applicable GST IGST = {igst}% (₹{value})', { igst, value: gst.igst.toFixed(2) });
    }
    const cgst = selectedItem.cgst ?? 0;
    const sgst = selectedItem.sgst ?? 0;
    return tr('Applicable GST CGST = {cgst}% (₹{value}) and SGST = {sgst}% (₹{value2})', { cgst, value: gst.cgst.toFixed(2), sgst, value2: gst.sgst.toFixed(2) });
  };

  const getLineAvailableQty = (lineIndex: number) => {
    const line = watchedLines?.[lineIndex];
    if (!line?.item_id || !line?.godown_id) return null;

    const key = `${line.item_id}:${line.godown_id}`;
    const qty = stockSummaryMap.get(key) ?? 0;
    const item = itemMap.get(line.item_id);
    const baseUnit = item?.unit ?? "";

    return `${parseFloat(qty.toFixed(3))} ${baseUnit} (stock)`;
  };

  const handleItemSelect = (index: number, itemId: string) => {
    setValue(`lines.${index}.item_id`, itemId, {
      shouldDirty: true,
      shouldValidate: true,
    });

    setValue(`lines.${index}.batch_id`, "", { shouldDirty: true }); // it belongs to the old item

    const selectedItem = itemMap.get(itemId);
    if (!selectedItem) return;

    // Auto-select default_sale alternate unit, else fall back to base unit
    const defaultAu = (selectedItem.alternate_units ?? []).find(
      (au) => au.is_default_sale,
    );
    let unitRate: number;
    if (defaultAu) {
      setValue(`lines.${index}.unit`, defaultAu.unit, { shouldDirty: true });
      setValue(
        `lines.${index}.conversion_factor`,
        defaultAu.conversion_factor,
        { shouldDirty: true },
      );
      unitRate =
        defaultAu.selling_price != null
          ? Number(defaultAu.selling_price)
          : Number(
              selectedItem.selling_price ??
                selectedItem.mrp ??
                selectedItem.purchase_price ??
                0,
            );
    } else {
      setValue(`lines.${index}.unit`, selectedItem.unit, { shouldDirty: true });
      setValue(`lines.${index}.conversion_factor`, 1, { shouldDirty: true });
      unitRate = Number(
        selectedItem.selling_price ??
          selectedItem.mrp ??
          selectedItem.purchase_price ??
          0,
      );
    }
    setValue(`lines.${index}.rate`, parseFloat(Number(unitRate).toFixed(2)), {
      shouldDirty: true,
      shouldValidate: true,
    });

    // Select appropriate GST rate
    const customerId = watch("party_id");
    let lineIsInterState = isInterState;

    if (customerId && company) {
      const customer = (customersData?.data ?? []).find(
        (c) => c.id === customerId,
      );
      if (customer) {
        lineIsInterState =
          company.state_code !== (customer.state_code ?? company.state_code);
      }
    }

    const igst = selectedItem.igst ?? 0;
    const sgst = selectedItem.sgst ?? 0;
    const cgst = selectedItem.cgst ?? 0;
    const gstRate = lineIsInterState
      ? igst > 0
        ? igst
        : 18
      : sgst + cgst > 0
        ? sgst + cgst
        : 18;
    setValue(`lines.${index}.gst_rate`, Number(gstRate), {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  // Rate is per base unit; taxable = base_quantity * rate * (1 - discount%)
  const calcLineTaxable = (line: InvoiceForm["lines"][number]) => {
    const baseQty = (line.quantity ?? 0) * (line.conversion_factor ?? 1);
    return (
      baseQty * (line.rate ?? 0) * (1 - (line.discount_percent ?? 0) / 100)
    );
  };

  const calcLineTotalAmount = (line: InvoiceForm["lines"][number]) => {
    const taxable = calcLineTaxable(line);
    return taxable * (1 + (line.gst_rate ?? 0) / 100);
  };

  const handleTotalAmountChange = (index: number, totalAmt: number) => {
    const line = watchedLines?.[index];
    if (!line) return;
    const qty = (line.quantity ?? 0) * (line.conversion_factor ?? 1);
    const discFactor = 1 - (line.discount_percent ?? 0) / 100;
    const gstFactor = 1 + (line.gst_rate ?? 0) / 100;
    const divisor = qty * discFactor * gstFactor;
    if (divisor === 0) return;
    let newRate = totalAmt / divisor;
    const newLineTotal =
      parseFloat(newRate.toFixed(2)) * qty * discFactor * gstFactor;

    if (newLineTotal > totalAmt) {
      newRate = parseFloat(newRate.toFixed(2)) - 0.01;
    }
    setValue(`lines.${index}.rate`, parseFloat(newRate.toFixed(2)), {
      shouldDirty: true,
    });
  };

  const totals = (watchedLines ?? []).reduce(
    (acc, line) => {
      const taxable = calcLineTaxable(line);
      const gst = calcGST(taxable, line.gst_rate ?? 18, isInterState ?? false);
      return {
        taxable: acc.taxable + round2(taxable),
        cgst: acc.cgst + gst.cgst,
        sgst: acc.sgst + gst.sgst,
        igst: acc.igst + gst.igst,
        grand: acc.grand + round2(taxable) + gst.cgst + gst.sgst + gst.igst,
      };
    },
    { taxable: 0, cgst: 0, sgst: 0, igst: 0, grand: 0 },
  );

  const onSubmit = (formData: InvoiceForm) => (batchWarnings.length ? setAsking(formData) : save(formData));

  const save = (formData: InvoiceForm) => {
    setAsking(null);
    const payload = {
      ...formData,
      invoice_date: dateToUtcIso(formData.invoice_date),
      lines: formData.lines.map((line) => ({
        ...line,
        batch_id: line.batch_id || null,
        unit: line.unit || null,
        conversion_factor: line.conversion_factor ?? 1,
        line_total: calcLineTaxable(line),
      })),
    } as Record<string, unknown>;

    if (isEditMode && invoiceId) {
      updateMutation.mutate({ id: invoiceId, data: payload });
      return;
    }

    createMutation.mutate(payload);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigate("/sales/invoices")}
            className="mb-2 inline-flex items-center gap-2 text-sm font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          >
            <ArrowLeft className="h-4 w-4" />
            {tr('Back to invoices')}
          </button>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {isEditMode ? tr('Edit SI-2') : tr('SI-2')}
          </h1>
        </div>
      </div>

      <Card>
        <CardHeader>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            {tr('Invoice Details')}
          </h2>
        </CardHeader>
        <CardContent>
          {isInvoiceLoading ? (
            <div className="py-8 text-sm text-gray-500 dark:text-gray-400">
              {tr('Loading invoice...')}
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Input
                  id="invoice_number"
                  label={tr('Invoice Number')}
                  placeholder="INV-0001"
                  error={errors.invoice_number?.message}
                  {...register("invoice_number")}
                />
                <SlideSelect
                  name="party_id"
                  label={tr('Customer')}
                  placeholder={tr('Select customer')}
                  panelTitle={tr('Select Customer')}
                  options={customerOptions}
                  value={watch("party_id")}
                  onChange={(val) =>
                    setValue("party_id", val, { shouldValidate: true })
                  }
                  error={errors.party_id?.message}
                  onAddNew={() => setShowAddCustomer(true)}
                  addNewLabel={tr('Add New Customer')}
                />
                <Input
                  id="invoice_date"
                  label={tr('Invoice Date')}
                  type="date"
                  error={errors.invoice_date?.message}
                  {...register("invoice_date")}
                />
                <Input
                  id="due_date"
                  label={tr('Due Date')}
                  type="date"
                  {...register("due_date")}
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="is_inter_state"
                  {...register("is_inter_state")}
                  className="rounded"
                />
                <label
                  htmlFor="is_inter_state"
                  className="text-sm text-gray-700 dark:text-gray-300"
                >
                  {tr('Inter-state sale (IGST instead of CGST+SGST)')}
                </label>
              </div>

              <div className="border-t dark:border-gray-700 pt-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                    {tr('Line Items')}
                  </h3>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => append(makeEmptyLine(defaultGodownId))}
                  >
                    <Plus className="mr-1 h-3 w-3" /> {tr('Add Line')}
                  </Button>
                </div>

                {errors.lines?.message && (
                  <p className="mb-2 text-sm text-red-500">
                    {errors.lines.message}
                  </p>
                )}

                <div className="space-y-3">
                  <div className="grid grid-cols-12 gap-2 px-1 text-xs font-medium text-gray-500 dark:text-gray-400">
                    <div className="col-span-3">{tr('Item')}</div>
                    <div className="col-span-2">{tr('Godown')}</div>
                    <div className="col-span-1">{tr('Qty')}</div>
                    <div className="col-span-2">{tr('Unit')}</div>
                    <div className="col-span-2">{tr('Rate/Base (₹)')}</div>
                    <div className="col-span-1">{tr('Disc %')}</div>
                    <div className="col-span-1 text-right">{tr('Total Amt')}</div>
                  </div>

                  {fields.map((field, index) => {
                    const selectedItemIds = new Set(
                      (watchedLines ?? [])
                        .filter((l, i) => i !== index && !itemMap.get(l.item_id)?.is_batch_tracked) // one line per batch
                        .map((l) => l.item_id)
                        .filter(Boolean),
                    );
                    const filteredItemOptions = itemOptions.filter(
                      (o) => !selectedItemIds.has(o.value),
                    );
                    const lineItemId = watchedLines?.[index]?.item_id ?? "";
                    const lineItem = itemMap.get(lineItemId);

                    // Build unit options: base unit + alternate units
                    const baseUnitOption = lineItem
                      ? {
                          value: lineItem.unit,
                          label: tr('{unit} (base)', { unit: lineItem.unit }),
                          subtitle:
                            lineItem.selling_price != null
                              ? `₹${Number(lineItem.selling_price).toFixed(2)}`
                              : undefined,
                          factor: 1,
                          sellingPrice: lineItem.selling_price ?? null,
                        }
                      : null;
                    const altUnitOptions = (
                      lineItem?.alternate_units ?? []
                    ).map((au) => ({
                      value: au.unit,
                      label: `${au.unit} (×${au.conversion_factor})`,
                      subtitle:
                        au.selling_price != null
                          ? `₹${Number(au.selling_price).toFixed(2)}`
                          : undefined,
                      factor: au.conversion_factor,
                      sellingPrice: au.selling_price ?? null,
                    }));
                    const allUnitOptions = baseUnitOption
                      ? [baseUnitOption, ...altUnitOptions]
                      : [];
                    const currentLineUnit = watch(`lines.${index}.unit`);

                    return (
                      <div key={field.id} className="space-y-2">
                        <div className="grid grid-cols-12 items-start gap-2">
                          {/* Item */}
                          <div className="col-span-3">
                            <SlideSelect
                              name={`lines.${index}.item_id`}
                              placeholder={tr('Select item')}
                              panelTitle={tr('Select Item')}
                              options={filteredItemOptions}
                              value={watch(`lines.${index}.item_id`)}
                              onChange={(val) => handleItemSelect(index, val)}
                            />
                          </div>
                          {/* Godown */}
                          <div className="col-span-2">
                            <SlideSelect
                              name={`lines.${index}.godown_id`}
                              placeholder={tr('Select godown')}
                              panelTitle={tr('Select Godown')}
                              options={godownOptions}
                              value={watch(`lines.${index}.godown_id`)}
                              onChange={(val) =>
                                setValue(`lines.${index}.godown_id`, val, {
                                  shouldValidate: true,
                                })
                              }
                            />
                          </div>
                          {/* Qty */}
                          <div className="col-span-1">
                            <input
                              type="number"
                              min="1"
                              step="1"
                              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none"
                              {...register(`lines.${index}.quantity`)}
                            />
                          </div>
                          {/* Unit selector */}
                          <div className="col-span-2">
                            {allUnitOptions.length > 0 ? (
                              <SlideSelect
                                name={`lines.${index}.unit`}
                                placeholder={tr('Unit')}
                                panelTitle={tr('Select Unit')}
                                options={allUnitOptions}
                                value={currentLineUnit ?? lineItem?.unit ?? ""}
                                onChange={(val) => {
                                  const selected = allUnitOptions.find(
                                    (o) => o.value === val,
                                  );
                                  setValue(`lines.${index}.unit`, val, {
                                    shouldDirty: true,
                                  });
                                  setValue(
                                    `lines.${index}.conversion_factor`,
                                    selected?.factor ?? 1,
                                    { shouldDirty: true },
                                  );
                                  if (selected?.sellingPrice != null) {
                                    setValue(
                                      `lines.${index}.rate`,
                                      Number(selected.sellingPrice),
                                      { shouldDirty: true },
                                    );
                                  }
                                }}
                              />
                            ) : (
                              <div className="flex items-center h-9 px-2 text-xs text-gray-400">
                                —
                              </div>
                            )}
                          </div>
                          {/* Rate per base unit */}
                          <div className="col-span-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none"
                              placeholder="0.00"
                              {...register(`lines.${index}.rate`)}
                            />
                          </div>
                          {/* Discount */}
                          <div className="col-span-1">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none"
                              {...register(`lines.${index}.discount_percent`)}
                            />
                          </div>
                          {/* Total Amount (incl. tax) + remove */}
                          <div className="col-span-1 flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 px-2 py-2 text-sm text-right focus:border-primary-500 focus:outline-none"
                              value={parseFloat(
                                calcLineTotalAmount(
                                  watchedLines?.[index] ?? {
                                    item_id: "",
                                    godown_id: "",
                                    quantity: 0,
                                    conversion_factor: 1,
                                    rate: 0,
                                    discount_percent: 0,
                                    gst_rate: 0,
                                  },
                                ).toFixed(2),
                              )}
                              onChange={(e) =>
                                handleTotalAmountChange(
                                  index,
                                  parseFloat(e.target.value) || 0,
                                )
                              }
                            />
                            {fields.length > 1 && (
                              <button
                                type="button"
                                onClick={() => remove(index)}
                                className="rounded p-1 hover:bg-red-50 dark:hover:bg-red-900/30 shrink-0"
                              >
                                <X className="h-4 w-4 text-red-500" />
                              </button>
                            )}
                          </div>
                        </div>
                        {lineItem?.is_batch_tracked && (
                          <BatchSelect
                            line={{ itemId: lineItem.id, name: lineItem.name, batchId: watchedLines[index].batch_id }}
                            batches={batchesOf(lineItem.id)}
                            unit={lineItem.unit}
                            saleDate={invoiceDate}
                            onChange={(val) => setValue(`lines.${index}.batch_id`, val, { shouldDirty: true })}
                          />
                        )}
                        {getLineGSTInfo(index) && (
                          <div className="text-xs text-gray-600 dark:text-gray-400 pl-1 flex justify-between items-center">
                            <span>{getLineGSTInfo(index)}</span>
                            {getLineAvailableQty(index) && (
                              <span className="text-right bg-blue-100 dark:bg-blue-900/40 px-2 py-1 rounded text-blue-900 dark:text-blue-200 font-semibold">
                                {tr('Available:')} {getLineAvailableQty(index)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 border-t dark:border-gray-700 pt-3 space-y-1 text-sm text-right">
                  <div className="flex items-center justify-between border-b dark:border-gray-700 pb-2">
                    <div>
                      <span
                        className={
                          isInterState ? "text-gray-500" : "text-gray-400"
                        }
                      >
                        {tr('CGST:')}{" "}
                      </span>
                      <span
                        className={`font-medium ${isInterState ? "text-gray-400" : ""}`}
                      >
                        {formatCurrency(totals.cgst)}
                      </span>
                    </div>
                    <div>
                      <span
                        className={
                          isInterState ? "text-gray-500" : "text-gray-400"
                        }
                      >
                        {tr('SGST:')}{" "}
                      </span>
                      <span
                        className={`font-medium ${isInterState ? "text-gray-400" : ""}`}
                      >
                        {formatCurrency(totals.sgst)}
                      </span>
                    </div>
                    <div>
                      <span
                        className={
                          isInterState ? "text-gray-500" : "text-gray-400"
                        }
                      >
                        {tr('IGST:')}{" "}
                      </span>
                      <span
                        className={`font-medium ${isInterState ? "" : "text-gray-400"}`}
                      >
                        {formatCurrency(totals.igst)}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500">{tr('Taxable:')} </span>
                      <span className="font-medium">
                        {formatCurrency(totals.taxable)}
                      </span>
                    </div>
                  </div>
                  <div className="">
                    <span className="text-gray-500 dark:text-gray-400">
                      {tr('Grand Total:')}{" "}
                    </span>
                    <span className="font-bold text-gray-900 dark:text-gray-100">
                      {formatCurrency(totals.grand)}
                    </span>
                  </div>
                  <div className="text-xs">
                    <span className="text-gray-500 dark:text-gray-400">
                      {tr('Round Off:')}{" "}
                    </span>
                    <span className="font-bold text-gray-900 dark:text-gray-100">
                      {formatCurrency(calcRoundOff(totals.grand).roundOff)}
                    </span>
                  </div>
                  <div className="text-base">
                    <span className="text-gray-500 dark:text-gray-400">
                      {tr('Net Payable:')}{" "}
                    </span>
                    <span className="text-lg font-bold text-gray-900 dark:text-gray-100">
                      {formatCurrency(calcRoundOff(totals.grand).netPayable)}
                    </span>
                  </div>
                </div>
              </div>

              <Input id="notes" label={tr('Notes')} {...register("notes")} />

              <div className="flex justify-end gap-3 border-t dark:border-gray-700 pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => navigate("/sales/invoices")}
                >
                  {tr('Cancel')}
                </Button>
                <Button
                  type="submit"
                  loading={createMutation.isPending || updateMutation.isPending}
                >
                  {isEditMode ? tr('Update') : tr('Create')}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      <BatchWarningModal open={!!asking} warnings={batchWarnings} onCancel={() => setAsking(null)} onSell={() => save(asking!)} />

      <PartyFormModal
        open={showAddCustomer}
        onClose={() => setShowAddCustomer(false)}
        defaultType="customer"
        onCreated={(party) => {
          queryClient.invalidateQueries({ queryKey: ["parties-customers"] });
          setValue("party_id", party.id, { shouldValidate: true });
        }}
      />
    </div>
  );
}
