import { Appointment, AuditLogEntry, Order, Product } from "./types.js";

const VALID_APPOINTMENT_TRANSITIONS: Record<Appointment["status"], Appointment["status"][]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export class MargaBusinessStore {
  private appointments: Appointment[];
  private products: Product[];
  private orders: Order[];
  private auditLogs: AuditLogEntry[] = [];

  constructor() {
    this.appointments = [
      {
        id: "apt-101",
        tenantId: "marga-studio",
        clientName: "Sofía Martínez",
        clientPhone: "+54 9 3492 551001",
        serviceName: "Corte + Brushing",
        staffName: "Julieta",
        date: "2026-12-28",
        time: "10:00",
        priceArs: 28000,
        status: "CONFIRMED",
      },
      {
        id: "apt-102",
        tenantId: "marga-studio",
        clientName: "Lucía Gómez",
        clientPhone: "+54 9 3492 551002",
        serviceName: "Coloración Completa",
        staffName: "Marga",
        date: "2026-12-28",
        time: "11:30",
        priceArs: 65000,
        status: "CONFIRMED",
      },
      {
        id: "apt-103",
        tenantId: "marga-studio",
        clientName: "Valentina Ruiz",
        clientPhone: "+54 9 3492 551003",
        serviceName: "Perfilado de Cejas",
        staffName: "Julieta",
        date: "2026-12-28",
        time: "15:00",
        priceArs: 15000,
        status: "PENDING",
      },
      {
        id: "apt-104",
        tenantId: "marga-studio",
        clientName: "Camila Torres",
        clientPhone: "+54 9 3492 551004",
        serviceName: "Nutrición Capilar",
        staffName: "Marga",
        date: "2026-12-27",
        time: "16:00",
        priceArs: 34000,
        status: "COMPLETED",
      },
      // Synthetic second tenant used only to verify strict multi-tenant isolation
      {
        id: "apt-201",
        tenantId: "comercio-demo-b",
        clientName: "Cliente Demo B",
        clientPhone: "+54 9 3492 559999",
        serviceName: "Servicio Demo B",
        staffName: "Staff Demo",
        date: "2026-12-28",
        time: "10:30",
        priceArs: 18000,
        status: "CONFIRMED",
      },
    ];

    this.products = [
      {
        id: "prod-01",
        tenantId: "marga-studio",
        sku: "SH-KER-500",
        name: "Shampoo Keratina 500ml",
        category: "Cuidado Capilar",
        priceArs: 24500,
        stock: 2,
        minStock: 5,
      },
      {
        id: "prod-02",
        tenantId: "marga-studio",
        sku: "SER-ARG-100",
        name: "Sérum Aceite de Argán 100ml",
        category: "Finalizadores",
        priceArs: 31000,
        stock: 14,
        minStock: 4,
      },
      {
        id: "prod-03",
        tenantId: "marga-studio",
        sku: "MAS-HID-250",
        name: "Máscara Hidratante 250g",
        category: "Tratamientos",
        priceArs: 27800,
        stock: 0,
        minStock: 3,
      },
      {
        id: "prod-99",
        tenantId: "comercio-demo-b",
        sku: "DEM-B-100",
        name: "Producto Demo B",
        category: "Demo",
        priceArs: 14000,
        stock: 1,
        minStock: 4,
      },
    ];

    this.orders = [
      {
        id: "ord-501",
        tenantId: "marga-studio",
        customerName: "Sofía Martínez",
        date: "2026-12-28",
        totalArs: 55500,
        status: "PAID",
        paymentProvider: "MERCADO_PAGO",
        items: [
          { productId: "prod-01", name: "Shampoo Keratina 500ml", quantity: 1, unitPriceArs: 24500 },
          { productId: "prod-02", name: "Sérum Aceite de Argán 100ml", quantity: 1, unitPriceArs: 31000 },
        ],
      },
      {
        id: "ord-502",
        tenantId: "marga-studio",
        customerName: "Lucía Gómez",
        date: "2026-12-27",
        totalArs: 27800,
        status: "DELIVERED",
        paymentProvider: "TRANSFER",
        items: [
          { productId: "prod-03", name: "Máscara Hidratante 250g", quantity: 1, unitPriceArs: 27800 },
        ],
      },
      {
        id: "ord-901",
        tenantId: "comercio-demo-b",
        customerName: "Cliente Demo B",
        date: "2026-12-28",
        totalArs: 14000,
        status: "PAID",
        paymentProvider: "CASH",
        items: [
          { productId: "prod-99", name: "Producto Demo B", quantity: 1, unitPriceArs: 14000 },
        ],
      },
    ];
  }

  listAppointments(tenantId: string, filters?: { date?: string; status?: Appointment["status"]; staffName?: string }): Appointment[] {
    return this.appointments.filter((a) => {
      if (a.tenantId !== tenantId) return false;
      if (filters?.date && a.date !== filters.date) return false;
      if (filters?.status && a.status !== filters.status) return false;
      if (filters?.staffName && !a.staffName.toLowerCase().includes(filters.staffName.toLowerCase())) return false;
      return true;
    });
  }

  getAppointmentById(tenantId: string, appointmentId: string): Appointment | undefined {
    return this.appointments.find((a) => a.tenantId === tenantId && a.id === appointmentId);
  }

  cancelAppointment(tenantId: string, appointmentId: string): { ok: true; appointment: Appointment } | { ok: false; error: string } {
    const apt = this.getAppointmentById(tenantId, appointmentId);
    if (!apt) {
      return { ok: false, error: `Turno ${appointmentId} no encontrado para el comercio ${tenantId}.` };
    }
    const allowed = VALID_APPOINTMENT_TRANSITIONS[apt.status];
    if (!allowed.includes("CANCELLED")) {
      return { ok: false, error: `Transición inválida: un turno en estado ${apt.status} no puede pasar a CANCELLED.` };
    }
    apt.status = "CANCELLED";
    return { ok: true, appointment: apt };
  }

  searchInventory(tenantId: string, filters?: { query?: string; onlyLowStock?: boolean }): Product[] {
    return this.products.filter((p) => {
      if (p.tenantId !== tenantId) return false;
      if (filters?.onlyLowStock && p.stock > p.minStock) return false;
      if (filters?.query) {
        const q = filters.query.toLowerCase();
        const match = p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }

  getProductById(tenantId: string, productId: string): Product | undefined {
    return this.products.find((p) => p.tenantId === tenantId && p.id === productId);
  }

  updateProductStock(tenantId: string, productId: string, newStock: number): { ok: true; product: Product } | { ok: false; error: string } {
    if (!Number.isInteger(newStock) || newStock < 0) {
      return { ok: false, error: "El stock debe ser un número entero mayor o igual a 0." };
    }
    const prod = this.getProductById(tenantId, productId);
    if (!prod) {
      return { ok: false, error: `Producto ${productId} no encontrado para el comercio ${tenantId}.` };
    }
    prod.stock = newStock;
    return { ok: true, product: prod };
  }

  getOrderById(tenantId: string, orderId: string): Order | undefined {
    return this.orders.find((o) => o.tenantId === tenantId && o.id === orderId);
  }

  getBusinessMetrics(tenantId: string, date?: string) {
    const apts = this.appointments.filter((a) => a.tenantId === tenantId && (!date || a.date === date));
    const ords = this.orders.filter((o) => o.tenantId === tenantId && (!date || o.date === date));
    const prods = this.products.filter((p) => p.tenantId === tenantId);

    const appointmentsRevenueArs = apts
      .filter((a) => a.status !== "CANCELLED")
      .reduce((acc, a) => acc + a.priceArs, 0);
    const ordersRevenueArs = ords
      .filter((o) => o.status === "PAID" || o.status === "DELIVERED")
      .reduce((acc, o) => acc + o.totalArs, 0);
    const lowStockProducts = prods.filter((p) => p.stock <= p.minStock);

    return {
      tenantId,
      date: date ?? "ALL",
      totalAppointments: apts.length,
      confirmedAppointments: apts.filter((a) => a.status === "CONFIRMED").length,
      pendingAppointments: apts.filter((a) => a.status === "PENDING").length,
      appointmentsRevenueArs,
      ordersCount: ords.length,
      ordersRevenueArs,
      totalRevenueArs: appointmentsRevenueArs + ordersRevenueArs,
      lowStockCount: lowStockProducts.length,
      outOfStockCount: prods.filter((p) => p.stock === 0).length,
    };
  }

  recordAudit(entry: Omit<AuditLogEntry, "id" | "timestamp">): AuditLogEntry {
    const MAX_AUDIT_LOGS = 500;
    const full: AuditLogEntry = {
      id: `aud-${this.auditLogs.length + 1}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    if (this.auditLogs.length >= MAX_AUDIT_LOGS) {
      this.auditLogs.shift();
    }
    this.auditLogs.push(full);
    return full;
  }

  getOtherTenantIds(activeTenantId: string): string[] {
    const ids = new Set<string>();
    for (const a of this.appointments) ids.add(a.tenantId);
    for (const p of this.products) ids.add(p.tenantId);
    for (const o of this.orders) ids.add(o.tenantId);
    ids.delete(activeTenantId);
    return [...ids];
  }

  getAuditLogs(tenantId?: string): AuditLogEntry[] {
    return tenantId ? this.auditLogs.filter((l) => l.tenantId === tenantId) : [...this.auditLogs];
  }
}
