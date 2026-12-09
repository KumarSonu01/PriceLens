import { Navigate, Outlet } from "react-router-dom";
import { useSelector } from "react-redux";

const SellerRoute = () => {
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

  if (userInfo.role !== "local_seller") {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
};

export default SellerRoute;
