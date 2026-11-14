import { createTheme } from "@mui/material/styles";

const headingFont = '"Playfair Display", serif';

const theme = createTheme({
    palette: {
        primary: { main: "#07478a", light: "#c8e6f9" },
        secondary: { main: "#f5efe9", contrastText: "#07478a" },
    },
    typography: {
        fontFamily: '"Montserrat", sans-serif',
        h1: { fontFamily: headingFont, fontWeight: 700 },
        h2: { fontFamily: headingFont, fontWeight: 700 },
        h3: { fontFamily: headingFont, fontWeight: 700, fontSize: "1.17rem" },
        h4: { fontFamily: headingFont, fontWeight: 700 },
    },
});

export default theme;