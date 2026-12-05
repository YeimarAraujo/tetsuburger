from pathlib import Path
from urllib.parse import urlparse
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.common.exceptions import ElementClickInterceptedException

base = "https://sicapco.vercel.app"
out = Path(__file__).parent / "selenium-capturas"
out.mkdir(exist_ok=True)
options = webdriver.ChromeOptions()
options.add_argument("--headless=new")
options.add_argument("--window-size=1440,900")

with webdriver.Chrome(options=options) as driver:
    wait = WebDriverWait(driver, 25)

    def visible(selector):
        return wait.until(lambda browser: next(
            (el for el in browser.find_elements(By.CSS_SELECTOR, selector) if el.is_displayed()), False
        ))

    def route(path):
        wait.until(lambda browser: urlparse(browser.current_url).path == path)

    def click(selector, by=By.CSS_SELECTOR):
        element = wait.until(lambda browser: next((el for el in browser.find_elements(by, selector) if el.is_displayed()), False))
        driver.execute_script("arguments[0].scrollIntoView({block:'center', behavior:'instant'})", element)
        def click_when_clear(browser):
            try:
                element.click()
                return True
            except ElementClickInterceptedException:
                return False
        wait.until(click_when_clear)

    driver.get(base)
    click('a[href="/login"]')
    route("/login")
    visible('input[type="email"],input[autocomplete="username"]')
    visible('input[type="password"]')
    assert driver.save_screenshot(str(out / "CA-WEB-01-acceso.png"))
    print("CA-WEB-01 APROBADO. El visitante llega al formulario de acceso.", flush=True)

    click('//*[self::a or self::button][contains(normalize-space(.), "Regístrate aquí")]', By.XPATH)
    wait.until(lambda browser: urlparse(browser.current_url).path.rstrip("/") in {"/register", "/registro", "/sign-up"})
    wait.until(lambda browser: any(button.is_displayed() and 'Siguiente paso' in button.text for button in browser.find_elements(By.TAG_NAME, 'button')))
    assert driver.save_screenshot(str(out / "CA-WEB-02-registro.png"))
    print("CA-WEB-02 APROBADO. El visitante abre el formulario de registro.", flush=True)



