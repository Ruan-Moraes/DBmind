package com.dbmind.infrastructure.exception;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

import java.net.URI;
import java.sql.SQLException;

/**
 * Trata exceções globalmente seguindo a RFC 7807 (Problem Details for HTTP APIs).
 */
@ControllerAdvice
public class GlobalExceptionHandler extends ResponseEntityExceptionHandler {

    @ExceptionHandler(IllegalArgumentException.class)
    public ProblemDetail handleIllegalArgument(IllegalArgumentException ex) {
        ProblemDetail problemDetail = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, ex.getMessage());
        problemDetail.setTitle("Parâmetros inválidos");
        problemDetail.setType(URI.create("https://api.dbmind.com/errors/bad-request"));
        return problemDetail;
    }

    @ExceptionHandler(SQLException.class)
    public ProblemDetail handleDatabaseError(SQLException ex) {
        ProblemDetail problemDetail = ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, 
            "Falha ao comunicar com o banco de dados alvo. Verifique as credenciais ou a disponibilidade.");
        problemDetail.setTitle("Erro de Conexão de Banco de Dados");
        problemDetail.setType(URI.create("https://api.dbmind.com/errors/database-connection"));
        return problemDetail;
    }

    @ExceptionHandler(Exception.class)
    public ProblemDetail handleGenericException(Exception ex) {
        ProblemDetail problemDetail = ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, 
            "Ocorreu um erro interno inesperado no DBMind.");
        problemDetail.setTitle("Erro Interno do Servidor");
        problemDetail.setType(URI.create("https://api.dbmind.com/errors/internal-error"));
        return problemDetail;
    }
}
