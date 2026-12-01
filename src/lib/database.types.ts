
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "app_settings": {
                  Row: {
                    "created_at": string,"description": string | null,"id": string,"key": string,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"key": string,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"key"?: string,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"id": string,"module": string,"new_values": Json | null,"occurred_at": string,"old_values": Json | null,"product_id": string | null,"product_name": string | null,"reason": string | null,"record_id": string | null,"table_name": string | null,"user_email": string | null,"user_id": string | null,"user_name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"id"?: string,"module": string,"new_values"?: Json | null,"occurred_at"?: string,"old_values"?: Json | null,"product_id"?: string | null,"product_name"?: string | null,"reason"?: string | null,"record_id"?: string | null,"table_name"?: string | null,"user_email"?: string | null,"user_id"?: string | null,"user_name"?: string | null
                  }
                  Update: {
                    "action"?: string,"id"?: string,"module"?: string,"new_values"?: Json | null,"occurred_at"?: string,"old_values"?: Json | null,"product_id"?: string | null,"product_name"?: string | null,"reason"?: string | null,"record_id"?: string | null,"table_name"?: string | null,"user_email"?: string | null,"user_id"?: string | null,"user_name"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"backups": {
                  Row: {
                    "created_at": string,"created_by": string | null,"data": NonNullable<Json>,"id": string,"kind": string,"label": string | null,"size_bytes": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"data": NonNullable<Json>,"id"?: string,"kind": string,"label"?: string | null,"size_bytes"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"data"?: NonNullable<Json>,"id"?: string,"kind"?: string,"label"?: string | null,"size_bytes"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"bar_inventory_items": {
                  Row: {
                    "category_name": string | null,"created_at": string,"id": string,"iesiri": number,"intrari": number,"min_stock": number | null,"notes": string | null,"package_qty": number,"portion_qty": number,"product_id": string,"product_name": string,"protocol": number,"purchase_price": number | null,"sale_price": number | null,"session_id": string,"stoc_final": number | null,"stoc_initial": number,"unit": Database["public"]['Enums']["unit_measure"],"updated_at": string,"updated_by": string | null,"valoare_protocol": number | null,"valoare_stoc": number | null,"valoare_vanduta": number | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "category_name"?: string | null,"created_at"?: string,"id"?: string,"iesiri"?: number,"intrari"?: number,"min_stock"?: number | null,"notes"?: string | null,"package_qty": number,"portion_qty": number,"product_id": string,"product_name": string,"protocol"?: number,"purchase_price"?: number | null,"sale_price"?: number | null,"session_id": string,"stoc_final"?: never,"stoc_initial"?: number,"unit": Database["public"]['Enums']["unit_measure"],"updated_at"?: string,"updated_by"?: string | null,"valoare_protocol"?: never,"valoare_stoc"?: never,"valoare_vanduta"?: never,"version"?: number
                  }
                  Update: {
                    "category_name"?: string | null,"created_at"?: string,"id"?: string,"iesiri"?: number,"intrari"?: number,"min_stock"?: number | null,"notes"?: string | null,"package_qty"?: number,"portion_qty"?: number,"product_id"?: string,"product_name"?: string,"protocol"?: number,"purchase_price"?: number | null,"sale_price"?: number | null,"session_id"?: string,"stoc_final"?: never,"stoc_initial"?: number,"unit"?: Database["public"]['Enums']["unit_measure"],"updated_at"?: string,"updated_by"?: string | null,"valoare_protocol"?: never,"valoare_stoc"?: never,"valoare_vanduta"?: never,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "bar_inventory_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bar_inventory_items_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "bar_inventory_sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"bar_inventory_sessions": {
                  Row: {
                    "created_at": string,"created_by": string | null,"finalized_at": string | null,"finalized_by": string | null,"id": string,"inventory_date": string,"needs_reconciliation": boolean,"notes": string | null,"previous_session_id": string | null,"reopen_reason": string | null,"reopened_at": string | null,"reopened_by": string | null,"status": Database["public"]['Enums']["session_status"],"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"finalized_at"?: string | null,"finalized_by"?: string | null,"id"?: string,"inventory_date": string,"needs_reconciliation"?: boolean,"notes"?: string | null,"previous_session_id"?: string | null,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"status"?: Database["public"]['Enums']["session_status"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"finalized_at"?: string | null,"finalized_by"?: string | null,"id"?: string,"inventory_date"?: string,"needs_reconciliation"?: boolean,"notes"?: string | null,"previous_session_id"?: string | null,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"status"?: Database["public"]['Enums']["session_status"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "bar_inventory_sessions_previous_session_id_fkey"
      columns: ["previous_session_id"]
isOneToOne: false
      referencedRelation: "bar_inventory_sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"bar_shift_items": {
                  Row: {
                    "cantitate_vanduta": number | null,"category_name": string | null,"created_at": string,"id": string,"iesiri_fara_vanzare": number,"intrari": number,"notes": string | null,"package_qty": number,"portion_qty": number,"product_id": string,"product_name": string,"protocol": number,"purchase_price": number | null,"sale_price": number | null,"shift_id": string,"stoc_final": number | null,"stoc_initial": number,"stoc_initial_original": number,"unit": Database["public"]['Enums']["unit_measure"],"updated_at": string,"updated_by": string | null,"valoare_protocol": number | null,"valoare_stoc_final": number | null,"valoare_vanduta": number | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cantitate_vanduta"?: never,"category_name"?: string | null,"created_at"?: string,"id"?: string,"iesiri_fara_vanzare"?: number,"intrari"?: number,"notes"?: string | null,"package_qty": number,"portion_qty": number,"product_id": string,"product_name": string,"protocol"?: number,"purchase_price"?: number | null,"sale_price"?: number | null,"shift_id": string,"stoc_final"?: number | null,"stoc_initial"?: number,"stoc_initial_original"?: number,"unit": Database["public"]['Enums']["unit_measure"],"updated_at"?: string,"updated_by"?: string | null,"valoare_protocol"?: never,"valoare_stoc_final"?: never,"valoare_vanduta"?: never,"version"?: number
                  }
                  Update: {
                    "cantitate_vanduta"?: never,"category_name"?: string | null,"created_at"?: string,"id"?: string,"iesiri_fara_vanzare"?: number,"intrari"?: number,"notes"?: string | null,"package_qty"?: number,"portion_qty"?: number,"product_id"?: string,"product_name"?: string,"protocol"?: number,"purchase_price"?: number | null,"sale_price"?: number | null,"shift_id"?: string,"stoc_final"?: number | null,"stoc_initial"?: number,"stoc_initial_original"?: number,"unit"?: Database["public"]['Enums']["unit_measure"],"updated_at"?: string,"updated_by"?: string | null,"valoare_protocol"?: never,"valoare_stoc_final"?: never,"valoare_vanduta"?: never,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "bar_shift_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bar_shift_items_shift_id_fkey"
      columns: ["shift_id"]
isOneToOne: false
      referencedRelation: "bar_shifts"
      referencedColumns: ["id"]
    }
                  ]
                },"bar_shifts": {
                  Row: {
                    "barman_id": string | null,"barman_name": string,"client_request_id": string | null,"closed_at": string | null,"closed_by": string | null,"created_at": string,"end_date": string,"id": string,"needs_reconciliation": boolean,"notes": string | null,"opened_at": string,"previous_shift_id": string | null,"reopen_reason": string | null,"reopened_at": string | null,"reopened_by": string | null,"start_date": string,"status": Database["public"]['Enums']["shift_status"],"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "barman_id"?: string | null,"barman_name": string,"client_request_id"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"end_date": string,"id"?: string,"needs_reconciliation"?: boolean,"notes"?: string | null,"opened_at"?: string,"previous_shift_id"?: string | null,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"start_date": string,"status"?: Database["public"]['Enums']["shift_status"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "barman_id"?: string | null,"barman_name"?: string,"client_request_id"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"end_date"?: string,"id"?: string,"needs_reconciliation"?: boolean,"notes"?: string | null,"opened_at"?: string,"previous_shift_id"?: string | null,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"start_date"?: string,"status"?: Database["public"]['Enums']["shift_status"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "bar_shifts_barman_id_fkey"
      columns: ["barman_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bar_shifts_previous_shift_id_fkey"
      columns: ["previous_shift_id"]
isOneToOne: false
      referencedRelation: "bar_shifts"
      referencedColumns: ["id"]
    }
                  ]
                },"categories": {
                  Row: {
                    "archived": boolean,"created_at": string,"id": string,"name": string,"scope": Database["public"]['Enums']["category_scope"],"sort_order": number,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"id"?: string,"name": string,"scope": Database["public"]['Enums']["category_scope"],"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"id"?: string,"name"?: string,"scope"?: Database["public"]['Enums']["category_scope"],"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"import_history": {
                  Row: {
                    "created_at": string,"created_by": string | null,"file_hash": string | null,"file_name": string | null,"id": string,"import_type": string,"rows_imported": number,"rows_skipped": number,"rows_total": number,"rows_updated": number,"summary": Json | null,"target_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"file_hash"?: string | null,"file_name"?: string | null,"id"?: string,"import_type": string,"rows_imported"?: number,"rows_skipped"?: number,"rows_total"?: number,"rows_updated"?: number,"summary"?: Json | null,"target_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"file_hash"?: string | null,"file_name"?: string | null,"id"?: string,"import_type"?: string,"rows_imported"?: number,"rows_skipped"?: number,"rows_total"?: number,"rows_updated"?: number,"summary"?: Json | null,"target_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"kitchen_inventory_items": {
                  Row: {
                    "category_name": string | null,"created_at": string,"id": string,"notes": string | null,"package_qty": number,"product_id": string,"product_name": string,"purchase_price": number | null,"session_id": string,"stoc_faptic": number | null,"unit": Database["public"]['Enums']["unit_measure"],"updated_at": string,"updated_by": string | null,"valoare_stoc": number | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "category_name"?: string | null,"created_at"?: string,"id"?: string,"notes"?: string | null,"package_qty": number,"product_id": string,"product_name": string,"purchase_price"?: number | null,"session_id": string,"stoc_faptic"?: number | null,"unit": Database["public"]['Enums']["unit_measure"],"updated_at"?: string,"updated_by"?: string | null,"valoare_stoc"?: never,"version"?: number
                  }
                  Update: {
                    "category_name"?: string | null,"created_at"?: string,"id"?: string,"notes"?: string | null,"package_qty"?: number,"product_id"?: string,"product_name"?: string,"purchase_price"?: number | null,"session_id"?: string,"stoc_faptic"?: number | null,"unit"?: Database["public"]['Enums']["unit_measure"],"updated_at"?: string,"updated_by"?: string | null,"valoare_stoc"?: never,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "kitchen_inventory_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "kitchen_inventory_items_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "kitchen_inventory_sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"kitchen_inventory_sessions": {
                  Row: {
                    "created_at": string,"created_by": string | null,"finalized_at": string | null,"finalized_by": string | null,"id": string,"inventory_date": string,"notes": string | null,"previous_session_id": string | null,"reopen_reason": string | null,"reopened_at": string | null,"reopened_by": string | null,"status": Database["public"]['Enums']["session_status"],"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"finalized_at"?: string | null,"finalized_by"?: string | null,"id"?: string,"inventory_date": string,"notes"?: string | null,"previous_session_id"?: string | null,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"status"?: Database["public"]['Enums']["session_status"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"finalized_at"?: string | null,"finalized_by"?: string | null,"id"?: string,"inventory_date"?: string,"notes"?: string | null,"previous_session_id"?: string | null,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"status"?: Database["public"]['Enums']["session_status"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "kitchen_inventory_sessions_previous_session_id_fkey"
      columns: ["previous_session_id"]
isOneToOne: false
      referencedRelation: "kitchen_inventory_sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"price_history": {
                  Row: {
                    "changed_by": string | null,"created_at": string,"id": string,"old_purchase_price": number | null,"old_sale_price": number | null,"package_qty": number | null,"portion_qty": number | null,"product_id": string,"purchase_price": number | null,"reason": string | null,"sale_price": number | null,"valid_from": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_by"?: string | null,"created_at"?: string,"id"?: string,"old_purchase_price"?: number | null,"old_sale_price"?: number | null,"package_qty"?: number | null,"portion_qty"?: number | null,"product_id": string,"purchase_price"?: number | null,"reason"?: string | null,"sale_price"?: number | null,"valid_from"?: string
                  }
                  Update: {
                    "changed_by"?: string | null,"created_at"?: string,"id"?: string,"old_purchase_price"?: number | null,"old_sale_price"?: number | null,"package_qty"?: number | null,"portion_qty"?: number | null,"product_id"?: string,"purchase_price"?: number | null,"reason"?: string | null,"sale_price"?: number | null,"valid_from"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_history_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "active": boolean,"archived_at": string | null,"category_id": string,"code": string,"created_at": string,"department": Database["public"]['Enums']["department"],"id": string,"min_stock": number | null,"name": string,"name_normalized": string | null,"notes": string | null,"package_qty": number,"portion_qty": number,"purchase_price": number | null,"purchase_unit": Database["public"]['Enums']["unit_measure"] | null,"sale_price": number | null,"supplier_id": string | null,"unit": Database["public"]['Enums']["unit_measure"],"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"archived_at"?: string | null,"category_id": string,"code": string,"created_at"?: string,"department": Database["public"]['Enums']["department"],"id"?: string,"min_stock"?: number | null,"name": string,"name_normalized"?: never,"notes"?: string | null,"package_qty"?: number,"portion_qty"?: number,"purchase_price"?: number | null,"purchase_unit"?: Database["public"]['Enums']["unit_measure"] | null,"sale_price"?: number | null,"supplier_id"?: string | null,"unit": Database["public"]['Enums']["unit_measure"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "active"?: boolean,"archived_at"?: string | null,"category_id"?: string,"code"?: string,"created_at"?: string,"department"?: Database["public"]['Enums']["department"],"id"?: string,"min_stock"?: number | null,"name"?: string,"name_normalized"?: never,"notes"?: string | null,"package_qty"?: number,"portion_qty"?: number,"purchase_price"?: number | null,"purchase_unit"?: Database["public"]['Enums']["unit_measure"] | null,"sale_price"?: number | null,"supplier_id"?: string | null,"unit"?: Database["public"]['Enums']["unit_measure"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "active": boolean,"created_at": string,"email": string | null,"full_name": string,"id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"email"?: string | null,"full_name"?: string,"id": string,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"email"?: string | null,"full_name"?: string,"id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"stock_locations": {
                  Row: {
                    "code": string,"created_at": string,"description": string | null,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description"?: string | null,"id"?: string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"stock_movements": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"location_id": string,"movement_date": string,"movement_type": Database["public"]['Enums']["movement_type"],"notes": string | null,"product_id": string,"quantity": number,"source_id": string,"source_table": string,"unit_cost": number | null,"unit_price": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"location_id": string,"movement_date": string,"movement_type": Database["public"]['Enums']["movement_type"],"notes"?: string | null,"product_id": string,"quantity": number,"source_id": string,"source_table": string,"unit_cost"?: number | null,"unit_price"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"location_id"?: string,"movement_date"?: string,"movement_type"?: Database["public"]['Enums']["movement_type"],"notes"?: string | null,"product_id"?: string,"quantity"?: number,"source_id"?: string,"source_table"?: string,"unit_cost"?: number | null,"unit_price"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_movements_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "stock_locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_movements_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"suppliers": {
                  Row: {
                    "active": boolean,"contact": string | null,"created_at": string,"email": string | null,"id": string,"name": string,"notes": string | null,"phone": string | null,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"contact"?: string | null,"created_at"?: string,"email"?: string | null,"id"?: string,"name": string,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "active"?: boolean,"contact"?: string | null,"created_at"?: string,"email"?: string | null,"id"?: string,"name"?: string,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"user_roles": {
                  Row: {
                    "assigned_by": string | null,"created_at": string,"id": string,"role": Database["public"]['Enums']["app_role"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_by"?: string | null,"created_at"?: string,"id"?: string,"role": Database["public"]['Enums']["app_role"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "assigned_by"?: string | null,"created_at"?: string,"id"?: string,"role"?: Database["public"]['Enums']["app_role"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_roles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "v_bar_sales_lines": {
                  Row: {
                    "barman_id": string | null,"barman_name": string | null,"cantitate_vanduta": number | null,"category_name": string | null,"end_date": string | null,"iesiri_fara_vanzare": number | null,"intrari": number | null,"package_qty": number | null,"portion_qty": number | null,"product_id": string | null,"product_name": string | null,"protocol": number | null,"purchase_price": number | null,"ref_id": string | null,"sale_date": string | null,"sale_price": number | null,"source": string | null,"start_date": string | null,"stoc_final": number | null,"stoc_initial": number | null,"unit": Database["public"]['Enums']["unit_measure"] | null,"valoare_protocol": number | null,"valoare_stoc": number | null,"valoare_vanduta": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "bar_session_discrepancies":
{ Args: { "p_session_id": string }; Returns: {
              "diferenta": number,"product_id": string,"product_name": string,"stoc_final_anterior": number,"stoc_initial_curent": number,"unit": Database["public"]['Enums']["unit_measure"]
            }[]
                           },
"close_shift":
{ Args: { "p_shift_id": string }; Returns: Json
                           },
"correct_shift_opening":
{ Args: { "p_expected_version"?: number,"p_item_id": string,"p_reason": string,"p_value": number }; Returns: {
              "cantitate_vanduta": number | null,
"category_name": string | null,
"created_at": string,
"id": string,
"iesiri_fara_vanzare": number,
"intrari": number,
"notes": string | null,
"package_qty": number,
"portion_qty": number,
"product_id": string,
"product_name": string,
"protocol": number,
"purchase_price": number | null,
"sale_price": number | null,
"shift_id": string,
"stoc_final": number | null,
"stoc_initial": number,
"stoc_initial_original": number,
"unit": Database["public"]['Enums']["unit_measure"],
"updated_at": string,
"updated_by": string | null,
"valoare_protocol": number | null,
"valoare_stoc_final": number | null,
"valoare_vanduta": number | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "bar_shift_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_backup":
{ Args: { "p_label"?: string,"p_store"?: boolean }; Returns: Json
                           },
"create_bar_session":
{ Args: { "p_date": string,"p_notes"?: string }; Returns: string
                           },
"create_kitchen_session":
{ Args: { "p_date": string,"p_notes"?: string }; Returns: string
                           },
"dashboard_charts":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"dashboard_summary":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"finalize_bar_session":
{ Args: { "p_session_id": string }; Returns: Json
                           },
"finalize_kitchen_session":
{ Args: { "p_session_id": string }; Returns: Json
                           },
"get_stored_backup":
{ Args: { "p_id": string }; Returns: Json
                           },
"import_inventory_quantities":
{ Args: { "p_file_hash"?: string,"p_file_name"?: string,"p_force"?: boolean,"p_import_type"?: string,"p_mode"?: string,"p_module": string,"p_rows": Json,"p_session_id": string }; Returns: Json
                           },
"import_products":
{ Args: { "p_file_hash"?: string,"p_file_name"?: string,"p_force"?: boolean,"p_mode"?: string,"p_rows": Json }; Returns: Json
                           },
"kitchen_comparison":
{ Args: { "p_current": string,"p_previous": string }; Returns: {
              "category_name": string,"pct_change": number,"product_id": string,"product_name": string,"qty_current": number,"qty_previous": number,"unit": Database["public"]['Enums']["unit_measure"],"value_current": number,"value_diff": number,"value_previous": number
            }[]
                           },
"reconcile_bar_session":
{ Args: { "p_mode": string,"p_reason": string,"p_session_id": string }; Returns: number
                           },
"reconcile_shift":
{ Args: { "p_mode": string,"p_product_ids"?: (string)[],"p_reason": string,"p_shift_id": string }; Returns: number
                           },
"refresh_inventory_prices":
{ Args: { "p_module": string,"p_session_id": string }; Returns: number
                           },
"reopen_bar_session":
{ Args: { "p_reason": string,"p_session_id": string }; Returns: undefined
                           },
"reopen_kitchen_session":
{ Args: { "p_reason": string,"p_session_id": string }; Returns: undefined
                           },
"reopen_shift":
{ Args: { "p_reason": string,"p_shift_id": string }; Returns: undefined
                           },
"restore_backup":
{ Args: { "p_confirmation": string,"p_data": Json }; Returns: Json
                           },
"shift_discrepancies":
{ Args: { "p_shift_id": string }; Returns: {
              "diferenta": number,"product_id": string,"product_name": string,"stoc_final_anterior": number,"stoc_inceput_curent": number,"unit": Database["public"]['Enums']["unit_measure"]
            }[]
                           },
"start_shift":
{ Args: { "p_barman_name"?: string,"p_client_request_id"?: string,"p_end_date": string,"p_notes"?: string,"p_start_date": string }; Returns: string
                           },
"sync_inventory_products":
{ Args: { "p_module": string,"p_session_id": string }; Returns: number
                           },
"sync_shift_products":
{ Args: { "p_shift_id": string }; Returns: number
                           },
"validate_backup":
{ Args: { "p_data": Json }; Returns: Json
                           }
          }
          Enums: {
            "app_role": "administrator"|"barman"|"bucatarie"|"manager","category_scope": "bar"|"bucatarie","department": "bar"|"bucatarie"|"ambele","movement_type": "stoc_initial"|"intrare"|"iesire"|"protocol"|"iesire_fara_vanzare"|"vanzare"|"corectie"|"inventar","session_status": "ciorna"|"finalizat"|"redeschis","shift_status": "deschisa"|"in_desfasurare"|"inchisa"|"redeschisa","unit_measure": "BUC"|"STICLA"|"ML"|"L"|"KG"|"G"|"PORTIE"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "app_role": ["administrator", "barman", "bucatarie", "manager"],"category_scope": ["bar", "bucatarie"],"department": ["bar", "bucatarie", "ambele"],"movement_type": ["stoc_initial", "intrare", "iesire", "protocol", "iesire_fara_vanzare", "vanzare", "corectie", "inventar"],"session_status": ["ciorna", "finalizat", "redeschis"],"shift_status": ["deschisa", "in_desfasurare", "inchisa", "redeschisa"],"unit_measure": ["BUC", "STICLA", "ML", "L", "KG", "G", "PORTIE"]
          }
        }
} as const
