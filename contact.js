document.addEventListener("DOMContentLoaded", () => {

    const form = document.querySelector("#email-form");
    const phoneInput = document.querySelector('input[type="tel"]');

    if (!form || !phoneInput || !window.intlTelInput) return;

    phoneInput.id = "Phone";
    phoneInput.name = "phone";
    phoneInput.setAttribute("data-name", "Phone");
    phoneInput.setAttribute("autocomplete", "tel");

    const iti = window.intlTelInput(phoneInput, {
        initialCountry: "cn",
        preferredCountries: ["cn", "fr", "ae", "be", "ma", "ch", "es"],
        separateDialCode: true,
        nationalMode: false,
        formatAsYouType: true,
        autoPlaceholder: "off",
        utilsScript: "https://cdn.jsdelivr.net/npm/intl-tel-input@25/build/js/utils.js"
    });

    // Hidden input for country code
    const countryCodeInput = document.createElement("input");
    countryCodeInput.type = "hidden";
    countryCodeInput.name = "Country code";
    countryCodeInput.setAttribute("data-name", "Country code");
    form.appendChild(countryCodeInput);

    function updateCountryCode() {
        const country = iti.getSelectedCountryData();
        countryCodeInput.value = country?.dialCode ? `+${country.dialCode}` : "";
    }

    function renameSearchInputAsCountryCode() {
        const country = iti.getSelectedCountryData();
        const searchInput = form.querySelector(".iti__search-input");

        if (!searchInput) return;

        searchInput.name = "Country code";
        searchInput.setAttribute("data-name", "Country code");
        searchInput.value = country?.dialCode ? `+${country.dialCode}` : "";
    }

    updateCountryCode();

    phoneInput.addEventListener("countrychange", updateCountryCode);

    form.addEventListener("submit", () => {
        updateCountryCode();
        renameSearchInputAsCountryCode();
        phoneInput.value = phoneInput.value.trim();
    });

});