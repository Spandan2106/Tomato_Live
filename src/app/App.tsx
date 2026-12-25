import { MotionConfig } from "framer-motion";
import { ThemeProvider } from "./providers/ThemeProvider";
import { QueryProvider } from "./providers/QueryProvider";
import { NotificationProvider } from "./providers/NotificationProvider";
import { AuthProvider } from "./providers/AuthProvider";
import { AppRouter } from "./router";

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <QueryProvider>
          <NotificationProvider>
            <AuthProvider>
              <AppRouter />
            </AuthProvider>
          </NotificationProvider>
        </QueryProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}

export default App;
