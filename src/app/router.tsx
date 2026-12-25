import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthGuard, GuestOnlyGuard, RoleGuard } from "../features/auth/RouteGuards";
import { LoginPage } from "../features/auth/LoginPage";
import { RegisterPage } from "../features/auth/RegisterPage";
import { NotFoundPage } from "../features/auth/StatusPages";
import { CustomerDashboard } from "../features/customer/CustomerDashboard";
import { PlaceOrderPage } from "../features/customer/PlaceOrderPage";
import { OrderHistoryPage } from "../features/customer/OrderHistoryPage";
import { OrderTrackingPage } from "../features/customer/OrderTrackingPage";
import { TrackLookupPage } from "../features/customer/TrackLookupPage";
import { RiderHomePage } from "../features/rider/RiderHomePage";
import { RiderOffersPage } from "../features/rider/RiderOffersPage";
import { RiderDeliveryPage } from "../features/rider/RiderDeliveryPage";
import { RiderSettingsPage } from "../features/rider/RiderSettingsPage";
import { AdminOverviewPage } from "../features/admin/AdminOverviewPage";
import { AdminHealthPage } from "../features/admin/AdminHealthPage";
import {
  AdminAnalyticsPage,
  AdminOrdersPage,
  AdminRidersPage
} from "../features/admin/AdminUnavailablePages";
import { getDefaultRouteForRole, useAuth } from "./providers/AuthProvider";

function RootRedirect() {
  const { user, isAuthenticated, isLoading } = useAuth();
  if (isLoading) return null;
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<RootRedirect />} />

        {/* Public auth routes */}
        <Route
          path="/login"
          element={
            <GuestOnlyGuard>
              <LoginPage />
            </GuestOnlyGuard>
          }
        />
        <Route
          path="/register"
          element={
            <GuestOnlyGuard>
              <RegisterPage />
            </GuestOnlyGuard>
          }
        />

        {/* Customer routes */}
        <Route
          path="/customer"
          element={
            <RoleGuard allowedRoles={["CUSTOMER"]}>
              <CustomerDashboard />
            </RoleGuard>
          }
        />
        <Route
          path="/customer/order/new"
          element={
            <RoleGuard allowedRoles={["CUSTOMER"]}>
              <PlaceOrderPage />
            </RoleGuard>
          }
        />
        <Route
          path="/customer/orders"
          element={
            <RoleGuard allowedRoles={["CUSTOMER"]}>
              <OrderHistoryPage />
            </RoleGuard>
          }
        />
        <Route
          path="/customer/track"
          element={
            <RoleGuard allowedRoles={["CUSTOMER"]}>
              <TrackLookupPage />
            </RoleGuard>
          }
        />
        <Route
          path="/customer/orders/:id"
          element={
            <RoleGuard allowedRoles={["CUSTOMER"]}>
              <OrderTrackingPage />
            </RoleGuard>
          }
        />

        {/* Rider routes */}
        <Route
          path="/rider"
          element={
            <RoleGuard allowedRoles={["RIDER"]}>
              <RiderHomePage />
            </RoleGuard>
          }
        />
        <Route
          path="/rider/offers"
          element={
            <RoleGuard allowedRoles={["RIDER"]}>
              <RiderOffersPage />
            </RoleGuard>
          }
        />
        <Route
          path="/rider/delivery"
          element={
            <RoleGuard allowedRoles={["RIDER"]}>
              <RiderDeliveryPage />
            </RoleGuard>
          }
        />
        <Route
          path="/rider/settings"
          element={
            <RoleGuard allowedRoles={["RIDER"]}>
              <RiderSettingsPage />
            </RoleGuard>
          }
        />

        {/* Admin routes */}
        <Route
          path="/admin"
          element={
            <RoleGuard allowedRoles={["ADMIN"]}>
              <AdminOverviewPage />
            </RoleGuard>
          }
        />
        <Route
          path="/admin/health"
          element={
            <RoleGuard allowedRoles={["ADMIN"]}>
              <AdminHealthPage />
            </RoleGuard>
          }
        />
        <Route
          path="/admin/orders"
          element={
            <RoleGuard allowedRoles={["ADMIN"]}>
              <AdminOrdersPage />
            </RoleGuard>
          }
        />
        <Route
          path="/admin/riders"
          element={
            <RoleGuard allowedRoles={["ADMIN"]}>
              <AdminRidersPage />
            </RoleGuard>
          }
        />
        <Route
          path="/admin/analytics"
          element={
            <RoleGuard allowedRoles={["ADMIN"]}>
              <AdminAnalyticsPage />
            </RoleGuard>
          }
        />

        {/* Fallback */}
        <Route
          path="*"
          element={
            <AuthGuard>
              <NotFoundPage />
            </AuthGuard>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
