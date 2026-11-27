import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface Supplier {
  id: string;
  code: string;
  name: string;
  category: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  lead_time_days: number;
  min_order_qty: number;
  min_order_value: number;
  payment_terms: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export const supplierKeys = {
  all: ["suppliers"] as const,
};

const DEMO_SUPPLIERS: Supplier[] = [
  {
    id: "00000000-0000-0000-0001-000000000001",
    code: "SUP-AMUL-01",
    name: "Amul Fresh Dairy Co-operative",
    category: "Dairy",
    lead_time_days: 1,
    min_order_qty: 20,
    min_order_value: 1000,
    payment_terms: "Net 7",
    contact_person: "Ramesh Patel",
    email: "orders@amuldairy.in",
    phone: "+91 98200 12345",
    is_active: true,
  },
  {
    id: "00000000-0000-0000-0001-000000000002",
    code: "SUP-BRIT-02",
    name: "Britannia Bakery & Bread Hub",
    category: "Bakery",
    lead_time_days: 1,
    min_order_qty: 15,
    min_order_value: 600,
    payment_terms: "Net 7",
    contact_person: "Sunil Thomas",
    email: "dispatch@britannia-dist.in",
    phone: "+91 98450 23456",
    is_active: true,
  },
  {
    id: "00000000-0000-0000-0001-000000000003",
    code: "SUP-NESTLE-03",
    name: "Nestle India Distribution",
    category: "Beverages",
    lead_time_days: 2,
    min_order_qty: 24,
    min_order_value: 2500,
    payment_terms: "Net 15",
    contact_person: "Kavita Menon",
    email: "sales@nestledist.com",
    phone: "+91 99100 34567",
    is_active: true,
  },
  {
    id: "00000000-0000-0000-0001-000000000004",
    code: "SUP-ITC-04",
    name: "ITC Foods & Savory Logistics",
    category: "Snacks",
    lead_time_days: 2,
    min_order_qty: 20,
    min_order_value: 1500,
    payment_terms: "Net 15",
    contact_person: "Deepak Verma",
    email: "orders@itcfoods.in",
    phone: "+91 97230 45678",
    is_active: true,
  },
  {
    id: "00000000-0000-0000-0001-000000000005",
    code: "SUP-FORTUNE-05",
    name: "Fortune Agri & Staples Hub",
    category: "Staples",
    lead_time_days: 3,
    min_order_qty: 10,
    min_order_value: 3000,
    payment_terms: "Net 30",
    contact_person: "Anand Kulkarni",
    email: "supply@fortuneagro.in",
    phone: "+91 98900 56789",
    is_active: true,
  },
  {
    id: "00000000-0000-0000-0001-000000000006",
    code: "SUP-HUL-06",
    name: "Hindustan Unilever Direct FMCG",
    category: "Personal Care",
    lead_time_days: 2,
    min_order_qty: 12,
    min_order_value: 2000,
    payment_terms: "Net 21",
    contact_person: "Priya Deshmukh",
    email: "fmcg@hulsupply.in",
    phone: "+91 98110 67890",
    is_active: true,
  },
];

export function useSuppliers() {
  return useQuery({
    queryKey: supplierKeys.all,
    queryFn: async () => {
      try {
        const { data, error } = await supabase
          .from("suppliers" as never)
          .select("*")
          .order("category", { ascending: true })
          .order("name", { ascending: true });

        if (error || !data || (data as unknown[]).length === 0) {
          return DEMO_SUPPLIERS;
        }
        return data as unknown as Supplier[];
      } catch {
        return DEMO_SUPPLIERS;
      }
    },
    staleTime: 60_000,
  });
}

export function useSupplierActions() {
  const qc = useQueryClient();

  return {
    saveSupplier: async (supplier: Partial<Supplier>) => {
      const { data, error } = await supabase.rpc("upsert_supplier", {
        p_id: supplier.id ?? null,
        p_code: supplier.code ?? null,
        p_name: supplier.name,
        p_category: supplier.category ?? "General",
        p_lead_time_days: supplier.lead_time_days ?? 2,
        p_min_order_qty: supplier.min_order_qty ?? 10,
        p_min_order_value: supplier.min_order_value ?? 0,
        p_payment_terms: supplier.payment_terms ?? "Net 15",
        p_contact_person: supplier.contact_person ?? null,
        p_email: supplier.email ?? null,
        p_phone: supplier.phone ?? null,
      });

      if (error) throw error;
      await qc.invalidateQueries({ queryKey: supplierKeys.all });
      return data;
    },
  };
}
