import React from 'react'
import ReactDOM from 'react-dom/client'
// Batch 7D — installs the global fetch patch (httpOnly cookie +
// X-CSRF-TOKEN) BEFORE any component calls the backend.
import './services/auth'
// Light / dark / system — sets <html data-theme> and follows the phone.
import './services/theme'
import './index.css'  // Global styles for your application
import { RouterProvider } from "react-router-dom";  // Import RouterProvider to use the router
import { router } from "./routes";  // Import the router configuration
import { StoreProvider } from './hooks/useGlobalReducer';  // Import the StoreProvider for global state management
import { BackendURL } from './components/BackendURL';
import 'bootstrap/dist/css/bootstrap.min.css';
// Colour tokens (Evolved palette) for both themes — after Bootstrap so
// its overrides win. Every colour in the app reads from here.
import './theme.css';

const Main = () => {
    
    if(! import.meta.env.VITE_BACKEND_URL ||  import.meta.env.VITE_BACKEND_URL == "") return (
        <React.StrictMode>
              <BackendURL/ >
        </React.StrictMode>
        );
    return (
        <React.StrictMode>  
            {/* Provide global state to all components */}
            <StoreProvider> 
                {/* Set up routing for the application */} 
                <RouterProvider router={router}>
                </RouterProvider>
            </StoreProvider>
        </React.StrictMode>
    );
}

// Render the Main component into the root DOM element.
ReactDOM.createRoot(document.getElementById('root')).render(<Main />)