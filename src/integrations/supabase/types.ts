export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      alerts: {
        Row: {
          action_type: string
          created_at: string | null
          id: string
          is_resolved: boolean | null
          message: string
          product_id: string | null
          title: string
          type: string
          store_id: string
        }
        Insert: {
          action_type: string
          created_at?: string | null
          id?: string
          is_resolved?: boolean | null
          message: string
          product_id?: string | null
          title: string
          type: string
          store_id?: string
        }
        Update: {
          action_type?: string
          created_at?: string | null
          id?: string
          is_resolved?: boolean | null
          message?: string
          product_id?: string | null
          title?: string
          type?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "alerts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          created_at: string | null
          id: string
          notes: string | null
          order_type: string
          product_id: string | null
          quantity: number
          status: string | null
          updated_at: string | null
          store_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          notes?: string | null
          order_type: string
          product_id?: string | null
          quantity: number
          status?: string | null
          updated_at?: string | null
          store_id?: string
        }
        Update: {
          created_at?: string | null
          id?: string
          notes?: string | null
          order_type?: string
          product_id?: string | null
          quantity?: number
          status?: string | null
          updated_at?: string | null
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category: string
          created_at: string | null
          demand_level: string | null
          expiry_date: string | null
          id: string
          name: string
          price: number
          reorder_threshold: number
          stock: number
          updated_at: string | null
          store_id: string
        }
        Insert: {
          category: string
          created_at?: string | null
          demand_level?: string | null
          expiry_date?: string | null
          id?: string
          name: string
          price: number
          reorder_threshold?: number
          stock?: number
          updated_at?: string | null
          store_id: string
        }
        Update: {
          category?: string
          created_at?: string | null
          demand_level?: string | null
          expiry_date?: string | null
          id?: string
          name?: string
          price?: number
          reorder_threshold?: number
          stock?: number
          updated_at?: string | null
          store_id?: string
        }
        Relationships: []
      }
      sales: {
        Row: {
          id: string
          product_id: string
          quantity: number
          sold_at: string
          unit_price: number
          store_id: string
          channel_id: string | null
          channel_order_id: string | null
        }
        Insert: {
          id?: string
          product_id: string
          quantity: number
          sold_at?: string
          unit_price: number
          store_id?: string
          channel_id?: string | null
          channel_order_id?: string | null
        }
        Update: {
          id?: string
          product_id?: string
          quantity?: number
          sold_at?: string
          unit_price?: number
          store_id?: string
          channel_id?: string | null
          channel_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      stores: {
        Row: { city: string | null; code: string; created_at: string; id: string; name: string }
        Insert: { city?: string | null; code: string; created_at?: string; id?: string; name: string }
        Update: { city?: string | null; code?: string; created_at?: string; id?: string; name?: string }
        Relationships: []
      }
      channels: {
        Row: {
          code: string
          color: string
          commission_pct: number
          created_at: string
          id: string
          is_active: boolean
          kind: string
          name: string
          sla_minutes: number
        }
        Insert: {
          code: string
          color?: string
          commission_pct?: number
          created_at?: string
          id?: string
          is_active?: boolean
          kind: string
          name: string
          sla_minutes?: number
        }
        Update: {
          code?: string
          color?: string
          commission_pct?: number
          created_at?: string
          id?: string
          is_active?: boolean
          kind?: string
          name?: string
          sla_minutes?: number
        }
        Relationships: []
      }
      store_channels: {
        Row: {
          buffer_pct: number
          buffer_units: number
          channel_id: string
          is_live: boolean
          store_id: string
          updated_at: string
        }
        Insert: {
          buffer_pct?: number
          buffer_units?: number
          channel_id: string
          is_live?: boolean
          store_id: string
          updated_at?: string
        }
        Update: {
          buffer_pct?: number
          buffer_units?: number
          channel_id?: string
          is_live?: boolean
          store_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      channel_listings: {
        Row: {
          channel_id: string
          external_sku: string
          id: string
          is_listed: boolean
          last_synced_at: string | null
          price: number
          product_id: string
          published_qty: number
          store_id: string
          sync_error: string | null
          sync_status: string
          updated_at: string
        }
        Insert: {
          channel_id: string
          external_sku: string
          id?: string
          is_listed?: boolean
          last_synced_at?: string | null
          price: number
          product_id: string
          published_qty?: number
          store_id: string
          sync_error?: string | null
          sync_status?: string
          updated_at?: string
        }
        Update: {
          channel_id?: string
          external_sku?: string
          id?: string
          is_listed?: boolean
          last_synced_at?: string | null
          price?: number
          product_id?: string
          published_qty?: number
          store_id?: string
          sync_error?: string | null
          sync_status?: string
          updated_at?: string
        }
        Relationships: []
      }
      channel_orders: {
        Row: {
          accepted_at: string | null
          channel_id: string
          customer_area: string | null
          delivered_at: string | null
          external_order_id: string
          id: string
          item_count: number
          placed_at: string
          reject_reason: string | null
          status: string
          store_id: string
          total: number
          updated_at: string
        }
        Insert: {
          accepted_at?: string | null
          channel_id: string
          customer_area?: string | null
          delivered_at?: string | null
          external_order_id: string
          id?: string
          item_count?: number
          placed_at?: string
          reject_reason?: string | null
          status?: string
          store_id: string
          total?: number
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          channel_id?: string
          customer_area?: string | null
          delivered_at?: string | null
          external_order_id?: string
          id?: string
          item_count?: number
          placed_at?: string
          reject_reason?: string | null
          status?: string
          store_id?: string
          total?: number
          updated_at?: string
        }
        Relationships: []
      }
      channel_order_items: {
        Row: {
          external_sku: string
          id: string
          listing_id: string | null
          name: string
          order_id: string
          product_id: string | null
          quantity: number
          unit_price: number
        }
        Insert: {
          external_sku: string
          id?: string
          listing_id?: string | null
          name: string
          order_id: string
          product_id?: string | null
          quantity: number
          unit_price: number
        }
        Update: {
          external_sku?: string
          id?: string
          listing_id?: string | null
          name?: string
          order_id?: string
          product_id?: string | null
          quantity?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "channel_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "channel_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_events: {
        Row: {
          channel_id: string | null
          created_at: string
          id: string
          kind: string
          message: string
          store_id: string
        }
        Insert: {
          channel_id?: string | null
          created_at?: string
          id?: string
          kind: string
          message: string
          store_id: string
        }
        Update: {
          channel_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          message?: string
          store_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      daily_channel_sales: {
        Row: { channel_id: string | null; day: string; revenue: number; store_id: string; units: number }
        Relationships: []
      }
      daily_product_sales: {
        Row: {
          day: string
          product_id: string
          revenue: number
          store_id: string
          units: number
        }
        Relationships: [
          {
            foreignKeyName: "sales_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      adjust_product_stock: {
        Args: { p_delta: number; p_notes?: string | null; p_order_type?: string; p_product_id: string }
        Returns: number
      }
      cancel_order: { Args: { p_order_id: string }; Returns: undefined }
      create_purchase_orders: { Args: { p_items: Json }; Returns: number }
      set_listing: { Args: { p_is_listed: boolean; p_listing_id: string; p_price?: number | null }; Returns: undefined }
      set_store_channel: {
        Args: { p_buffer_pct?: number; p_buffer_units?: number; p_channel_id: string; p_is_live: boolean; p_store_id: string }
        Returns: undefined
      }
      update_channel_order_status: { Args: { p_order_id: string; p_source?: string; p_status: string }; Returns: string }
      create_store: { Args: { p_city?: string | null; p_code: string; p_name: string }; Returns: string }
      transfer_stock: {
        Args: { p_from_product_id: string; p_notes?: string | null; p_quantity: number; p_to_store_id: string }
        Returns: Json
      }
      receive_order: { Args: { p_order_id: string }; Returns: number }
      record_sale: { Args: { p_product_id: string; p_quantity?: number }; Returns: number }
      resolve_alert: { Args: { p_alert_id: string }; Returns: undefined }
      upsert_product: {
        Args: {
          p_category: string
          p_expiry_date?: string | null
          p_id?: string | null
          p_initial_stock?: number
          p_name: string
          p_price: number
          p_reorder_threshold: number
          p_store_id?: string | null
        }
        Returns: string
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
