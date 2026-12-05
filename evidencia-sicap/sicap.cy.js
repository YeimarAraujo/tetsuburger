describe('SICAP Web | Integración de navegación', () => {
  it('INT-WEB-01 enlaza la portada con el módulo de autenticación', () => {
    cy.visit('/');
    cy.get('a[href="/login"]').filter(':visible').first().click();
    cy.location('pathname').should('eq', '/login');
    cy.get('input[type="email"], input[autocomplete="username"]', { timeout: 20000 }).should('be.visible');
    cy.get('input[type="password"]').should('be.visible');
    cy.screenshot('INT-WEB-01-portada-a-login', { capture: 'runner' });
  });

  it('INT-WEB-02 abre el registro desde el módulo de autenticación', () => {
    cy.visit('/login');
    cy.contains(/regístrate aquí/i, { timeout: 20000 }).click();
    cy.location('pathname').should('match', /^\/(register|registro|sign-up)\/?$/);
    cy.contains('Información Personal', { timeout: 20000 }).should('be.visible');
    cy.contains('button', 'Siguiente paso').should('be.visible');
    cy.screenshot('INT-WEB-02-login-a-registro', { capture: 'runner' });
  });
});


