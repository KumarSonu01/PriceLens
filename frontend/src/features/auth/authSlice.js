import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import api from "../../api/axios";

// Clean up any legacy token-bearing localStorage entries from older versions
if (typeof window !== "undefined") {
  try {
    window.localStorage.removeItem("userInfo");
  } catch {
    // ignore storage access issues
  }
}

export const hydrateAuth = createAsyncThunk(
  "auth/hydrate",
  async (_, { rejectWithValue }) => {
    try {
      const { data } = await api.get("/auth/profile", {
        skipAuthRefresh: true,
      });
      return data;
    } catch {
      return rejectWithValue(null);
    }
  }
);

export const logoutSession = createAsyncThunk("auth/logoutSession", async () => {
  try {
    await api.post("/auth/logout");
  } catch {
    // clear local state even if server call fails
  }
});

const initialState = {
  userInfo: null,
  authChecked: false,
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setCredentials: (state, action) => {
      state.userInfo = action.payload;
      state.authChecked = true;
    },
    logout: (state) => {
      state.userInfo = null;
      state.authChecked = true;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(hydrateAuth.fulfilled, (state, action) => {
        state.userInfo = action.payload;
        state.authChecked = true;
      })
      .addCase(hydrateAuth.rejected, (state) => {
        state.userInfo = null;
        state.authChecked = true;
      })
      .addCase(logoutSession.fulfilled, (state) => {
        state.userInfo = null;
        state.authChecked = true;
      });
  },
});

export const { setCredentials, logout } = authSlice.actions;

export default authSlice.reducer;
