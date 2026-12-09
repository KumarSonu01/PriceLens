import { Navigate, Outlet } from "react-router-dom";
import { useSelector } from "react-redux";

const AdminRoute = () => {
  const { userInfo, authChecked } = useSelector((state) => state.auth);

  if (!authChecked) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="w-7 h-7 rounded-full border-2 border-line border-t-signal animate-spin" />
      </div>
    );
  }

  if (!userInfo) {
    return <Navigate to="/login" replace />;
  }

  if (userInfo.role !== "admin") {
    return <Navigate to="/" replace />;
  }

  if (userInfo.mfaSetupRequired || !userInfo.mfaEnabled) {
    return <Navigate to="/profile?mfaSetup=required" replace />;
  }

  return <Outlet />;
};

export default AdminRoute;
